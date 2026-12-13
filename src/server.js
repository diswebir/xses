'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const QRCode = require('qrcode');

const { loadEnv, config, isInstalled } = require('./config');
const db = require('./db');
const sec = require('./security');
const { randomToken, sha256 } = require('./crypto');
const billing = require('./services/billing');
const clinic = require('./services/clinic');
const testing = require('./services/testing');
const installer = require('./installer');
const E = require('./assessment/engine');

const PT_COOKIE = 'xs_pt';
const CONSENT_VERSION = '1.0';

loadEnv();

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('x-powered-by', false);
if (config().trustProxy) app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
  },
}));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
app.use(express.json({ limit: '4kb' }));
app.use(cookieParser());
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

app.use((req, res, next) => {
  res.locals.siteName = config().siteName;
  res.locals.user = null;
  res.locals.csrf = '';
  next();
});

// ---------- Installer (available only until install.lock exists) ----------
app.use((req, res, next) => {
  if (isInstalled() || req.path.startsWith('/static') || req.path === '/install') return next();
  res.redirect('/install');
});

app.get('/install', (req, res) => {
  if (isInstalled()) return res.redirect('/login');
  installer.ensureInstallKey();
  res.render('install', { title: 'نصب سامانه', errors: [], form: { dbHost: 'localhost', dbPort: 3306, baseUrl: '' }, csrf: null });
});

app.post('/install', express.urlencoded({ extended: false }), async (req, res, next) => {
  try {
    if (isInstalled()) return res.redirect('/login');
    const form = installer.parseForm(req.body);
    const errors = installer.validate(form);
    const key = installer.ensureInstallKey();
    if (!installer.safeEqual(form.installKey, key)) errors.unshift('کلید نصب نادرست است. مقدار فایل storage/install-key.txt را وارد کنید.');
    if (errors.length) return res.status(400).render('install', { title: 'نصب سامانه', errors, form, csrf: null });
    try {
      await installer.testConnection(form);
    } catch (e) {
      return res.status(400).render('install', { title: 'نصب سامانه', errors: ['اتصال به MySQL برقرار نشد: ' + e.code || e.message], form, csrf: null });
    }
    await installer.runInstall(form);
    res.render('install_done', { title: 'نصب انجام شد' });
  } catch (e) {
    next(e);
  }
});

app.use(sec.loadUser);
app.use(sec.csrf);
app.use(async (req, res, next) => {
  try {
    const row = await db.one("SELECT `value` FROM settings WHERE `key` = 'site_name'");
    res.locals.siteName = (row && row.value) || config().siteName;
    res.locals.baseUrl = config().baseUrl;
    next();
  } catch (e) { next(e); }
});

// ---------- Auth ----------
app.get('/', (req, res) => {
  if (!req.user) return res.redirect('/login');
  res.redirect(req.user.role === 'super_admin' ? '/admin' : '/c');
});

app.get('/login', (req, res) => {
  if (req.user) return res.redirect('/');
  res.render('login', { title: 'ورود', error: null });
});

app.post('/login', sec.loginLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const u = await db.one('SELECT * FROM users WHERE email = ?', [email]);
    const fail = () => res.status(401).render('login', { title: 'ورود', error: 'ایمیل یا رمز عبور نادرست است.' });
    if (!u || !u.active || (u.locked_until && new Date(u.locked_until) > new Date())) {
      if (u && u.locked_until && new Date(u.locked_until) > new Date()) {
        return res.status(423).render('login', { title: 'ورود', error: 'حساب موقتاً قفل شده است. بعداً تلاش کنید.' });
      }
      return fail();
    }
    if (!(await sec.verifyPassword(password, u.password_hash))) {
      const n = u.failed_logins + 1;
      await db.query('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?',
        [n, n >= 8 ? new Date(Date.now() + 15 * 60e3) : null, u.id]);
      return fail();
    }
    await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = NOW() WHERE id = ?', [u.id]);
    await sec.createSession(res, req, u.id);
    await sec.audit(u.center_id, u.id, 'auth.login', null, req.ip);
    res.redirect(u.role === 'super_admin' ? '/admin' : '/c');
  } catch (e) { next(e); }
});

app.post('/logout', async (req, res, next) => {
  try {
    await sec.destroySession(req, res);
    res.redirect('/login');
  } catch (e) { next(e); }
});

// ---------- Super admin ----------
const admin = sec.requireRole('super_admin');
app.get('/admin', admin, async (req, res, next) => {
  try {
    const centers = await db.query(`SELECT c.*, s.id AS sub_id, p.name AS plan_name, s.ends_at, s.patients_used, s.patients_quota
      FROM centers c LEFT JOIN subscriptions s ON s.center_id = c.id AND s.status = 'active' AND s.ends_at > NOW()
      LEFT JOIN plans p ON p.id = s.plan_id ORDER BY c.id DESC`);
    res.render('admin', { title: 'مدیریت سامانه', centers, plans: await billing.listPlans(), tests: billing.TESTS, flash: req.query.msg || null });
  } catch (e) { next(e); }
});

app.post('/admin/centers', admin, async (req, res, next) => {
  try {
    const b = req.body;
    const email = String(b.owner_email || '').trim().toLowerCase();
    if (!b.name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || String(b.owner_password || '').length < 10) {
      return res.redirect('/admin?msg=' + encodeURIComponent('اطلاعات مرکز ناقص یا نامعتبر است (رمز حداقل ۱۰ کاراکتر).'));
    }
    const id = await clinic.createCenterWithOwner({
      name: String(b.name).slice(0, 200), phone: String(b.phone || '').slice(0, 40), address: String(b.address || '').slice(0, 500),
      ownerName: String(b.owner_name || 'مدیر مرکز').slice(0, 200), ownerEmail: email,
      ownerPasswordHash: await sec.hashPassword(String(b.owner_password)),
    });
    await sec.audit(null, req.user.id, 'center.create', `center:${id}`, req.ip);
    res.redirect('/admin?msg=' + encodeURIComponent('مرکز ایجاد شد.'));
  } catch (e) { next(e); }
});

app.post('/admin/plans', admin, async (req, res, next) => {
  try {
    const tests = [].concat(req.body.tests || []).filter((t) => billing.TESTS[t]);
    const id = await billing.createPlan({
      name: String(req.body.name || '').slice(0, 150),
      price: Math.max(0, Number(req.body.price) || 0),
      maxPatients: Math.max(1, Number(req.body.max_patients) || 1),
      durationDays: Math.max(1, Number(req.body.duration_days) || 30),
      tests,
    });
    await sec.audit(null, req.user.id, 'plan.create', `plan:${id}`, req.ip);
    res.redirect('/admin?msg=' + encodeURIComponent('پلن ایجاد شد.'));
  } catch (e) { next(e); }
});

app.post('/admin/subscriptions', admin, async (req, res, next) => {
  try {
    const id = await billing.activateSubscription({
      centerId: Number(req.body.center_id), planId: Number(req.body.plan_id),
      paymentRef: String(req.body.payment_ref || '').slice(0, 190),
    });
    await sec.audit(Number(req.body.center_id), req.user.id, 'subscription.activate', `subscription:${id}`, req.ip);
    res.redirect('/admin?msg=' + encodeURIComponent('بسته فعال شد.'));
  } catch (e) { next(e); }
});

app.post('/admin/centers/:id/status', admin, async (req, res, next) => {
  try {
    const status = req.body.status === 'suspended' ? 'suspended' : 'active';
    await db.query('UPDATE centers SET status = ? WHERE id = ?', [status, Number(req.params.id)]);
    await sec.audit(Number(req.params.id), req.user.id, 'center.status', status, req.ip);
    res.redirect('/admin?msg=' + encodeURIComponent('وضعیت مرکز به‌روز شد.'));
  } catch (e) { next(e); }
});

// ---------- Center area (owner / secretary / clinician) ----------
const center = sec.requireRole('center_owner', 'secretary', 'clinician');
const ownerOnly = sec.requireRole('center_owner');
const clinicalRoles = sec.requireRole('center_owner', 'clinician');

app.get('/c', center, async (req, res, next) => {
  try {
    const sub = await billing.activeSubscription(req.user.center_id);
    const assignments = await clinic.listAssignments(req.user.center_id, 20);
    res.render('center_dashboard', { title: 'داشبورد مرکز', sub, assignments, role: req.user.role, msg: req.query.msg || null });
  } catch (e) { next(e); }
});

app.get('/c/assignments/new', center, async (req, res, next) => {
  try {
    const sub = await billing.activeSubscription(req.user.center_id);
    const available = sub ? sub.tests.map((k) => ({ key: k, title: billing.TESTS[k] })) : [];
    res.render('assignment_new', { title: 'ارجاع آزمون جدید', sub, available, error: null });
  } catch (e) { next(e); }
});

app.post('/c/assignments', center, async (req, res, next) => {
  try {
    const created = await clinic.createAssignment({ user: req.user, testKey: String(req.body.test_key || ''), ip: req.ip });
    res.redirect(`/c/assignments/${created.id}?new=1`);
  } catch (e) {
    if (e.expose) {
      const sub = await billing.activeSubscription(req.user.center_id);
      const available = sub ? sub.tests.map((k) => ({ key: k, title: billing.TESTS[k] })) : [];
      return res.status(400).render('assignment_new', { title: 'ارجاع آزمون جدید', sub, available, error: e.message });
    }
    next(e);
  }
});

app.get('/c/assignments/:id', center, async (req, res, next) => {
  try {
    const a = await clinic.getAssignment(req.user.center_id, Number(req.params.id));
    if (!a) return res.status(404).render('error', { title: 'یافت نشد', message: 'این مورد پیدا نشد.' });
    const token = clinic.assignmentToken(a);
    const link = token ? `${config().baseUrl}/t/${token}` : null;
    const qr = link ? await QRCode.toDataURL(link, { margin: 1, width: 320, errorCorrectionLevel: 'M' }) : null;
    const report = await clinic.getReport(req.user.center_id, a.id);
    const canSeeReport = ['center_owner', 'clinician'].includes(req.user.role);
    res.render('assignment', {
      title: 'جزئیات ارجاع', a, qr, link, report: canSeeReport ? report : null,
      hasReport: !!report, canSeeReport, testTitle: billing.TESTS[a.test_key] || a.test_key,
      isNew: req.query.new === '1', msg: null,
    });
  } catch (e) { next(e); }
});

app.get('/c/patients', center, async (req, res, next) => {
  try {
    res.render('patients', { title: 'مراجعین', patients: await clinic.listPatients(req.user.center_id), canSeeReport: ['center_owner', 'clinician'].includes(req.user.role) });
  } catch (e) { next(e); }
});

app.get('/c/reports/:assignmentId', clinicalRoles, async (req, res, next) => {
  try {
    const r = await clinic.getReport(req.user.center_id, Number(req.params.assignmentId));
    if (!r) return res.status(404).render('error', { title: 'گزارش یافت نشد', message: 'گزارشی برای این آزمون ثبت نشده است.' });
    const a = await clinic.getAssignment(req.user.center_id, Number(req.params.assignmentId));
    await sec.audit(req.user.center_id, req.user.id, 'report.view', `assignment:${a.id}`, req.ip);
    res.render('report', { title: 'گزارش آزمون', r, a, data: r.data, E, locked: !!r.locked_at });
  } catch (e) { next(e); }
});

app.post('/c/reports/:assignmentId/lock', clinicalRoles, async (req, res, next) => {
  try {
    await clinic.lockReport({ user: req.user, assignmentId: Number(req.params.assignmentId), ip: req.ip });
    res.redirect(`/c/reports/${Number(req.params.assignmentId)}`);
  } catch (e) { next(e); }
});

app.get('/c/users', ownerOnly, async (req, res, next) => {
  try {
    res.render('users', { title: 'کاربران مرکز', users: await clinic.listUsers(req.user.center_id), error: null, msg: req.query.msg || null });
  } catch (e) { next(e); }
});

app.post('/c/users', ownerOnly, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const pw = String(req.body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || pw.length < 10) {
      const users = await clinic.listUsers(req.user.center_id);
      return res.status(400).render('users', { title: 'کاربران مرکز', users, error: 'ایمیل معتبر و رمز حداقل ۱۰ کاراکتر لازم است.', msg: null });
    }
    await clinic.createUser({
      centerId: req.user.center_id, role: String(req.body.role), email,
      passwordHash: await sec.hashPassword(pw), fullName: String(req.body.full_name || '').slice(0, 200),
    });
    await sec.audit(req.user.center_id, req.user.id, 'user.create', email, req.ip);
    res.redirect('/c/users?msg=' + encodeURIComponent('کاربر ایجاد شد.'));
  } catch (e) {
    if (e.expose) return res.status(400).render('error', { title: 'خطا', message: e.message });
    if (e.code === 'ER_DUP_ENTRY') return res.status(400).render('error', { title: 'خطا', message: 'این ایمیل قبلاً ثبت شده است.' });
    next(e);
  }
});

// ---------- Patient flow (QR) ----------
app.use('/t/:token', sec.patientLimiter);

async function loadPatientAssignment(req, res) {
  const a = await testing.findByTokenHash(sha256(req.params.token));
  if (!a) {
    res.status(404).render('patient_message', { title: 'لینک نامعتبر', message: 'این لینک معتبر نیست. از منشی مرکز لینک یا کد QR جدید بخواهید.' });
    return null;
  }
  return a;
}

function ptCookieHash(req) {
  const c = req.cookies && req.cookies[PT_COOKIE];
  return c ? sha256(c) : null;
}

app.get('/t/:token', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (a.status === 'completed') return res.render('patient_message', { title: 'آزمون تکمیل شده', message: 'این آزمون قبلاً کامل شده است. از مرکز خود برای دریافت نتیجه پیگیری کنید.' });
    if (a.status === 'expired' || a.status === 'cancelled') return res.render('patient_message', { title: 'لینک منقضی شده', message: 'مهلت این لینک تمام شده است. از منشی مرکز لینک جدید بخواهید.' });
    if (a.status === 'in_progress') {
      if (testing.isBoundTo(a, ptCookieHash(req))) return res.redirect(`/t/${req.params.token}/test`);
      return res.status(403).render('patient_message', { title: 'دستگاه دیگر', message: 'این آزمون روی دستگاه دیگری در حال انجام است.' });
    }
    if (!req.cookies[PT_COOKIE]) res.cookie(PT_COOKIE, randomToken(24), { ...sec.cookieOpts(req), path: '/t' });
    res.render('patient_register', {
      title: 'ثبت‌نام آزمون', token: req.params.token, consentVersion: CONSENT_VERSION,
      error: null, form: {},
      test: billing.TESTS[a.test_key] || a.test_key,
    });
  } catch (e) { next(e); }
});

app.post('/t/:token/register', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    const b = req.body;
    const form = {
      first_name: String(b.first_name || '').trim().slice(0, 100),
      last_name: String(b.last_name || '').trim().slice(0, 100),
      birth_year: Number(b.birth_year),
      gender: ['female', 'male', 'other', 'unspecified'].includes(b.gender) ? b.gender : 'unspecified',
      education: String(b.education || '').trim().slice(0, 100),
      phone: String(b.phone || '').replace(/[^0-9+]/g, '').slice(0, 20),
    };
    const year = new Date().getFullYear();
    const errors = [];
    if (form.first_name.length < 2 || form.last_name.length < 2) errors.push('نام و نام خانوادگی را کامل وارد کنید.');
    if (!Number.isInteger(form.birth_year) || form.birth_year < year - 110 || form.birth_year > year - 5) errors.push('سال تولد معتبر نیست.');
    if (b.consent !== 'yes') errors.push('برای ادامه باید با پردازش اطلاعات خود موافقت کنید.');
    if (!req.cookies[PT_COOKIE]) errors.push('کوکی مرورگر فعال نیست. آن را فعال کنید و دوباره QR را اسکن کنید.');
    if (errors.length) {
      return res.status(400).render('patient_register', { title: 'ثبت‌نام آزمون', token: req.params.token, consentVersion: CONSENT_VERSION, error: errors.join(' '), form, test: billing.TESTS[a.test_key] || a.test_key });
    }
    await testing.register({
      assignmentId: a.id, cookieHash: ptCookieHash(req),
      data: { ...form, consent_version: CONSENT_VERSION },
    });
    res.redirect(`/t/${req.params.token}/test`);
  } catch (e) {
    if (e.expose) return res.status(e.status || 400).render('patient_message', { title: 'خطا', message: e.message });
    next(e);
  }
});

app.get('/t/:token/test', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (!testing.isBoundTo(a, ptCookieHash(req)) || a.status !== 'in_progress') {
      if (a.status === 'completed') return res.redirect(`/t/${req.params.token}/done`);
      return res.redirect(`/t/${req.params.token}`);
    }
    const cur = await testing.currentItem(a);
    if (!cur) return res.redirect(`/t/${req.params.token}/done`);
    res.render('patient_test', {
      title: 'آزمون', token: req.params.token, item: cur.item, answered: cur.answered,
      scale: E.loadContent().bank.scale,
    });
  } catch (e) { next(e); }
});

app.post('/t/:token/answer', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    const r = await testing.submit({
      assignmentId: a.id, cookieHash: ptCookieHash(req),
      itemId: req.body.item_id, response: req.body.response,
    });
    res.redirect(r.done ? `/t/${req.params.token}/done` : `/t/${req.params.token}/test`);
  } catch (e) {
    if (e.status === 409) return res.redirect(`/t/${req.params.token}/test`);
    if (e.expose) return res.status(e.status || 400).render('patient_message', { title: 'خطا', message: e.message });
    next(e);
  }
});

app.post('/t/:token/event', async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    await testing.recordEvent({ assignment: a, cookieHash: ptCookieHash(req), type: String((req.body && req.body.type) || '') });
    res.status(204).end();
  } catch (e) { next(e); }
});

app.get('/t/:token/done', noStore, async (req, res, next) => {
  try {
    const a = await loadPatientAssignment(req, res);
    if (!a) return;
    if (a.status !== 'completed') return res.redirect(`/t/${req.params.token}`);
    res.render('patient_message', { title: 'پایان آزمون', message: 'آزمون شما با موفقیت ثبت شد. از همکاری شما سپاسگزاریم. نتیجه‌ی آزمون توسط روان‌شناس مرکز بررسی و با شما در میان گذاشته می‌شود.' });
  } catch (e) { next(e); }
});

// ---------- Errors ----------
app.use((req, res) => {
  res.status(404).render('error', { title: 'یافت نشد', message: 'صفحه‌ی مورد نظر پیدا نشد.' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') return res.status(403).render('error', { title: 'خطای امنیتی', message: 'درخواست معتبر نیست.' });
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).render('error', { title: 'درخواست نامعتبر', message: 'داده‌ی ارسال‌شده قابل پردازش نیست.' });
  console.error('[error]', err && err.stack ? err.stack : err);
  res.status(500).render('error', { title: 'خطای سامانه', message: 'خطایی رخ داد. لطفاً بعداً دوباره تلاش کنید.' });
});

module.exports = { app };
