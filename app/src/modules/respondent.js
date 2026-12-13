'use strict';
/**
 * Respondent-facing flow: scan → verify (OTP + last 4 of national id) →
 * register → consent → intro → test → result.
 *
 * Hard rules:
 *  - the assignment token is a random 22-char value; only its SHA-256 is stored
 *  - a token can create exactly ONE session; a re-scan shows the resume page
 *  - nothing about the client identity is ever present in the URL
 *  - respondent sessions live in a separate cookie namespace from staff sessions
 */

const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const sec = require('../http/security');
const session = require('../http/session');
const quota = require('../services/quota');
const tenancy = require('../services/tenancy');
const views = require('../views/respondent');

const MAX_OTP_TRIES = 5;

async function findAssignment(token) {
  if (!/^[A-Za-z0-9]{16,32}$/.test(String(token || ''))) throw E.notFound('کد ورودی معتبر نیست.');
  const row = await db.one(
    `SELECT a.*, t.name AS test_name, t.subtitle, t.est_minutes, t.min_age, t.max_age, t.instructions, t.mode AS test_mode,
            c.name AS center_name, c.slug AS center_slug, c.city, c.phone AS center_phone, c.branding, c.settings, c.status AS center_status
     FROM assignments a JOIN tests t ON t.id = a.test_id JOIN centers c ON c.id = a.center_id
     WHERE a.token_hash = ? LIMIT 1`,
    [cr.sha256(String(token))]
  );
  if (!row) throw E.notFound('این کد QR برای این سامانه معتبر نیست.');
  if (row.center_status === 'suspended') throw E.forbidden('این مرکز فعلاً غیرفعال است.');
  if (row.status === 'cancelled') throw E.gone('این درخواست لغو شده است. از منشی مرکز بخواهید کد جدید بدهد.');
  if (new Date(String(row.expires_at).replace(' ', 'T') + 'Z') < new Date()) throw E.gone('مهلت استفاده از این کد تمام شده است.');
  return row;
}

async function scanLanding(ctx) {
  const a = await findAssignment(ctx.params.token);
  const existing = await db.one('SELECT id, code, status, items_asked, started_at, completed_at FROM assessment_sessions WHERE assignment_id = ? ORDER BY id DESC LIMIT 1', [a.id]);
  const rs = session.getRespondentCookie(ctx) ? await session.readRespondent(session.getRespondentCookie(ctx)) : null;
  if (rs && rs.assignment_id === a.id) return views.resume(ctx, { a, rs });
  if (existing && (existing.status === 'completed')) return views.alreadyDone(ctx, { a, existing });
  await db.run('UPDATE assignments SET scans = scans + 1, used_at = COALESCE(used_at, NOW()) WHERE id = ?', [a.id]);
  return views.welcome(ctx, { a });
}

async function verify(ctx) {
  const a = await findAssignment(ctx.params.token);
  const b = validate(ctx.body, {
    otp: { type: 'code', label: 'کد ۶ رقمی', required: true, pattern: /^\d{6}$/, message: 'کد باید ۶ رقم باشد.' },
    last4: { type: 'code', label: '۴ رقم آخر کد ملی', max: 6 },
    accept: { type: 'bool', default: false }
  });
  if (a.otp_attempts >= MAX_OTP_TRIES) {
    await tenancy.audit({ center: { id: a.center_id }, user: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path }, 'assign.blocked', { type: 'assignment', id: a.id }, { otp_tries: a.otp_attempts });
    throw E.locked('به دلیل تلاش‌های ناموفق زیاد، این کد قفل شد. از منشی بخواهید کد جدید صادر کند.');
  }
  if (!cr.safeEqual(cr.hmac(config.security.appKey, b.otp), a.otp_hash)) {
    await db.run('UPDATE assignments SET otp_attempts = otp_attempts + 1 WHERE id = ?', [a.id]);
    await db.run('INSERT INTO session_events (center_id, seq, type, severity, meta, created_at) VALUES (?,?,?,?,?,NOW())',
      [a.center_id, 0, 'OTP_FAIL', 2, JSON.stringify({ ip: ctx.ip })]);
    throw E.unauthorized('کد ۶ رقمی نادرست است. اگر آن را گم کرده‌اید، از منشی کد جدید بخواهید.');
  }
  if (a.verify_last4) {
    const cl = await db.one('SELECT national_last4 FROM clients WHERE id = ?', [a.client_id]);
    const want = (cl && cl.national_last4) || '';
    const got = ids.toEnDigits(String(b.last4 || '')).replace(/\D/g, '').slice(-4);
    if (want && got !== want) throw E.unauthorized('۴ رقم آخر کد ملی با ثبت این مرکز مطابقت ندارد.');
  }
  const key = cr.randomBytes(32).toString('base64url');
  const s = await session.createRespondent({
    center_id: a.center_id, assignment_id: a.id, client_id: a.client_id, test_id: a.test_id,
    mode: a.mode, key
  }, { ip: ctx.ip, ua: ctx.ua, hours: config.security.respondentHours });
  session.setRespondentCookie(ctx, s.token, s.hours);
  await db.run('UPDATE assignments SET otp_attempts = 0, used_at = COALESCE(used_at, NOW()) WHERE id = ?', [a.id]);
  await tenancy.audit({ center: { id: a.center_id }, user: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path }, 'assign.verified', { type: 'assignment', id: a.id });
  if (ctx.isApi) return { ok: true, next: '/p/step/register' };
  return ctx.redirect('/p/step/register');
}

/** step 2: light registration (also creates the clients row if the centre left it blank) */
async function register(ctx) {
  const rs = await mustRespondent(ctx);
  const a = await db.one('SELECT * FROM assignments WHERE id = ?', [rs.assignment_id]);
  if (!a) throw E.gone('درخواست یافت نشد.');
  const cl = await db.one('SELECT * FROM clients WHERE id = ? AND center_id = ?', [a.client_id, rs.center_id]);
  if (!cl) throw E.notFound('پرونده مراجع پیدا نشد.');
  if (ctx.method === 'GET') return views.register(ctx, { a, cl, rs });

  const b = validate(ctx.body, {
    first_name: { type: 'string', label: 'نام', required: true, min: 2, max: 80 },
    last_name: { type: 'string', label: 'نام خانوادگی', required: true, min: 2, max: 120 },
    gender: { type: 'enum', label: 'جنسیت', required: true, values: ['male', 'female', 'unknown'] },
    age: { type: 'int', label: 'سن', required: true, min: 10, max: 100 },
    education: { type: 'enum', label: 'تحصیلات', values: ['', 'بی‌سواد', 'ابتدایی', 'راهنمایی', 'دبیرستان', 'دیپلم', 'فوق‌دیپلم', 'کارشناسی', 'ارشد', 'دکتری'] },
    occupation: { type: 'string', label: 'شغل', max: 120 },
    marital: { type: 'enum', label: 'وضعیت تأهل', values: ['', 'مجرد', 'متأهل', 'در جریان طلاق', 'طلق', 'بیوه'] },
    city: { type: 'string', label: 'شهر', max: 80 },
    phone: { type: 'mobile', label: 'موبایل' },
    contact_ok: { type: 'bool' }
  });
  const patch = {
    first_name: b.first_name, last_name: b.last_name, gender: b.gender, age: b.age,
    education: b.education || cl.education, occupation: b.occupation || cl.occupation,
    marital: b.marital || cl.marital, city: b.city || cl.city, updated_at: ids.sqlDate(new Date())
  };
  if (b.phone && b.phone !== cr.unprotect(cl.phone_enc, config.security.dataKey || config.security.appKey)) {
    patch.phone_hash = cr.blindIndex(b.phone, config.security.appKey);
    patch.phone_enc = cr.protect(b.phone, config.security.dataKey || config.security.appKey);
  }
  await db.run('UPDATE clients SET ? WHERE id = ? AND center_id = ?', [patch, cl.id, rs.center_id]);
  await db.run(
    `INSERT INTO registrations (center_id, client_id, phone_hash, name, last_ip, device_fp, created_at, updated_at)
     VALUES (?,?,?,?,?,?,NOW(),NOW())
     ON DUPLICATE KEY UPDATE client_id = VALUES(client_id), last_ip = VALUES(last_ip), updated_at = NOW()`,
    [rs.center_id, cl.id, cl.phone_hash || cr.blindIndex(b.phone || String(cl.id), config.security.appKey),
      `${b.first_name} ${b.last_name}`, (ctx.ip || '').slice(0, 45), sec.clientFingerprint(ctx)]
  );
  rs.name = `${b.first_name} ${b.last_name}`;
  await reSeal(ctx, rs);
  return ctx.redirect('/p/step/consent');
}

const CONSENT_DEFAULT = [
  'این پرسش‌نامه یک ابزار روان‌سنجی است و نتیجه آن برچسب بیماری یا تشخیص نیست.',
  'پاسخ‌ها فقط در پرونده شما در همین مرکز نگهداری می‌شود و به مرکز دیگری منتقل نمی‌گردد.',
  'گزارش نهایی پس از بررسی متخصص مرکز برای شما قابل مشاهده است.',
  'داده‌های هویتی شما رمزنگاری‌شده ذخیره می‌شود و هر زمان می‌توانید درخواست حذف بدهید.',
  'برای حفظ اعتبار نتیجه، پاسخ‌ها باید از طرف خودتان و بدون کمک دیگران داده شود.'
];

async function consent(ctx) {
  const rs = await mustRespondent(ctx);
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [rs.center_id]);
  const st = ids.parseJsonSafe(c.settings, {}) || {};
  const version = (await db.one("SELECT v FROM platform_settings WHERE k = 'platform.consent_version'") || {}).v || '1.0';
  if (ctx.method === 'GET') return views.consent(ctx, { c, items: st.consent_text ? null : CONSENT_DEFAULT, custom: st.consent_text || null, version });

  const b = validate(ctx.body, {
    agree: { type: 'bool', required: true },
    own_answers: { type: 'bool', required: true },
    adult: { type: 'bool', required: true },
    signature: { type: 'string', label: 'نام و نام خانوادگی (امضا)', required: true, min: 3, max: 120 },
    scrolled: { type: 'bool', default: false }
  });
  if (!b.agree || !b.own_answers || !b.adult) {
    throw E.badRequest('برای شروع آزمون، هر سه مورد باید تأیید شود.');
  }
  await db.run(
    'INSERT INTO client_consents (center_id, client_id, assignment_id, version, scope, signature_text, ip, ua, signed_at) VALUES (?,?,?,?,?,?,?,?,NOW())',
    [rs.center_id, rs.client_id, rs.assignment_id, version, JSON.stringify({ agree: b.agree, own: b.own_answers, adult: b.adult, scrolled: !!b.scrolled }),
      b.signature, (ctx.ip || '').slice(0, 45), (ctx.ua || '').slice(0, 280)]
  );
  rs.consent = version;
  await reSeal(ctx, rs);
  return ctx.redirect('/p/step/briefing');
}

async function briefing(ctx) {
  const rs = await mustRespondent(ctx);
  const a = await db.one('SELECT * FROM assignments WHERE id = ?', [rs.assignment_id]);
  const t = await db.one('SELECT * FROM tests WHERE id = ?', [a.test_id]);
  if (ctx.method === 'GET') return views.briefing(ctx, { a, t, rs });
  return ctx.redirect('/p/step/start');
}

async function startSession(ctx) {
  const rs = await mustRespondent(ctx);
  const a = await db.one('SELECT * FROM assignments WHERE id = ?', [rs.assignment_id]);
  const t = await db.one('SELECT * FROM tests WHERE id = ?', [a.test_id]);
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [rs.center_id]);
  const st = tenancy.settings(c, 'anticheat', {});
  const client = await db.one('SELECT * FROM clients WHERE id = ?', [a.client_id]);

  // one active session per assignment; resume instead of duplicating
  const cur = await db.one("SELECT * FROM assessment_sessions WHERE assignment_id = ? AND status IN ('started') ORDER BY id DESC LIMIT 1", [a.id]);
  if (cur) {
    if (cur.device_fp && cur.device_fp !== sec.clientFingerprint(ctx)) {
      await db.run('INSERT INTO session_events (session_id, center_id, seq, type, severity, meta, created_at) VALUES (?,?,?,?,?,?,NOW())',
        [cur.id, cur.center_id, cur.current_seq, 'DEVICE_CHANGE', 3, JSON.stringify({ from: cur.device_fp, to: sec.clientFingerprint(ctx) })]);
      await db.run('UPDATE assessment_sessions SET events_count = events_count + 1 WHERE id = ?', [cur.id]);
    }
    await db.run("UPDATE assessment_sessions SET resumed_count = resumed_count + 1, last_activity_at = NOW() WHERE id = ?", [cur.id]);
    rs.session_id = cur.id;
    await reSeal(ctx, rs);
    if (ctx.isApi) return { session: cur.code, resumed: true };
    return ctx.redirect('/p/test');
  }

  const active = await db.count("SELECT COUNT(*) AS c FROM assessment_sessions WHERE center_id = ? AND status = 'started' AND last_activity_at > DATE_SUB(NOW(), INTERVAL 20 MINUTE)", [rs.center_id]);
  const sub = await quota.currentSubscription(rs.center_id);
  const feats = quota.features(sub);
  const cap = Number(sub && sub.max_concurrent_sessions) || 5;
  if (active >= cap) throw E.quota('ظرفیت اجرای همزمان این مرکز تکمیل شده است. کمی بعد دوباره تلاش کنید.', { active, cap });

  const key = cr.randomBytes(32).toString('base64url');
  const now = ids.sqlDate(new Date());
  const code = ids.code('SES', 7);
  const sessionId = await db.tx(async (t2) => {
    const id = await t2.insert('assessment_sessions', {
      code, center_id: rs.center_id, client_id: a.client_id, assignment_id: a.id, test_id: a.test_id,
      test_code: a.test_code, mode: a.mode === 'fixed_full' && !feats.fixed_full ? 'adaptive' : (a.mode || 'adaptive'),
      status: 'started', started_at: now, last_activity_at: now,
      ip: (ctx.ip || '').slice(0, 45), ua: (ctx.ua || '').slice(0, 300),
      device_fp: sec.clientFingerprint(ctx),
      screen: JSON.stringify(ctx.body.screen || {}), locale: ctx.headers['accept-language'] || '',
      tz_offset: Number(ctx.body.tz_offset || 210), session_key_hash: cr.sha256(key),
      chain_hash: cr.sha256('init|' + code)
    });
    await t2.run("UPDATE assignments SET status = 'started', used_at = NOW() WHERE id = ? AND status = 'pending'", [a.id]);
    return id;
  });

  rs.session_id = sessionId;
  rs.session_code = code;
  rs.key = key;
  rs.test_id = a.test_id;
  rs.client_name = `${client.first_name} ${client.last_name}`;
  rs.anticheat = st;
  await reSeal(ctx, rs);
  await tenancy.audit({ center: { id: rs.center_id }, user: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path },
    'test.start', { type: 'session', id: sessionId }, { mode: a.mode, test: a.test_code });
  if (ctx.isApi) return { session: code, id: sessionId };
  return ctx.redirect('/p/test');
}

/** respondent cookie guard */
async function mustRespondent(ctx) {
  const token = session.getRespondentCookie(ctx);
  const rs = token ? await session.readRespondent(token) : null;
  if (!rs) {
    if (ctx.isApi) throw E.unauthorized('نشست شما پایان یافته است. صفحه را تازه‌سازی کنید.');
    throw Object.assign(E.unauthorized(), { redirect: '/p/' + (ctx.query.token || '') });
  }
  if (!rs.key) rs.key = cr.randomBytes(32).toString('base64url');
  ctx.respondent = rs;
  return rs;
}

async function reSeal(ctx, rs) {
  const token = session.getRespondentCookie(ctx);
  if (!token) return;
  try {
    await db.run('UPDATE respondent_tokens SET payload_enc = ? WHERE token_hash = ?',
      [cr.encrypt(JSON.stringify(rs), config.security.appKey, 'respondent'), session.hash(token)]);
  } catch (e) { /* the cookie still works for the current page */ }
}

async function hall(ctx) {
  const rs = await mustRespondent(ctx);
  const a = await db.one('SELECT * FROM assignments WHERE id = ?', [rs.assignment_id]);
  const s = await db.one('SELECT * FROM assessment_sessions WHERE id = ?', [rs.session_id]);
  const rep = s ? await db.one("SELECT code, status, published_at FROM reports WHERE session_id = ? ORDER BY version DESC LIMIT 1", [s.id]) : null;
  return views.hall(ctx, { a, s, rep, rs });
}

async function testShell(ctx) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) return ctx.redirect('/p/step/start');
  const sess = await db.one('SELECT * FROM assessment_sessions WHERE id = ?', [rs.session_id]);
  if (!sess) return ctx.redirect('/p/step/start');
  if (sess.status === 'completed') return views.hall(ctx, { a: await findAssignmentSafe(rs.assignment_id), s: sess, rep: await db.one('SELECT code, status, published_at FROM reports WHERE session_id = ? ORDER BY version DESC LIMIT 1', [sess.id]), rs });
  if (sess.status !== 'started') return views.hall(ctx, { a: await findAssignmentSafe(rs.assignment_id), s: sess, rep: null, rs });
  const a = await db.one('SELECT a.*, t.name AS test_name FROM assignments a JOIN tests t ON t.id = a.test_id WHERE a.id = ?', [rs.assignment_id]);
  const t = await db.one('SELECT * FROM tests WHERE id = ?', [a.test_id]);
  const c = await db.one('SELECT * FROM centers WHERE id = ?', [rs.center_id]);
  ctx.center = c;
  return views.testPage(ctx, { a, t, s: sess, anticheat: tenancy.settings(c, 'anticheat', {}) });
}

async function findAssignmentSafe(id) {
  return db.one('SELECT a.*, t.name AS test_name, c.name AS center_name, c.city, c.slug AS center_slug FROM assignments a JOIN tests t ON t.id = a.test_id JOIN centers c ON c.id = a.center_id WHERE a.id = ?', [id]) || {};
}

async function myReport(ctx) {
  const code = String(ctx.params.code || '');
  const rep = await db.one('SELECT * FROM reports WHERE code = ? AND status = ? LIMIT 1', [code, 'published']);
  if (!rep) throw E.notFound('گزارش یافت نشد یا هنوز منتشر نشده است.');
  const rs = await mustRespondent(ctx).catch(() => null);
  if (!rs || rs.center_id !== rep.center_id || rep.client_id !== rs.client_id) {
    throw E.forbidden('این گزارش به حساب شما متصل نیست.');
  }
  await db.run('UPDATE reports SET views = views + 1 WHERE id = ?', [rep.id]);
  const data = ids.parseJsonSafe(rep.data, {});
  return require('../views/reportView').render(ctx, data, rep, { watermark: true, mode: 'client' });
}

function routes(router) {
  const pub = { public: true, csrf: false, respondent: true };
  // literal steps first — '/p/:token' would otherwise capture them as a token
  router.get('/p/test', pub, async (ctx) => testShell(ctx));
  router.get('/p/hall', pub, async (ctx) => hall(ctx));
  router.get('/p/:token', Object.assign({ name: 'scan' }, pub), async (ctx) => scanLanding(ctx));
  router.post('/p/:token/verify', pub, async (ctx) => {
    await sec.limit(ctx, 'otp', 8, 4);
    return verify(ctx);
  });
  router.get('/p/step/register', pub, async (ctx) => register(ctx));
  router.post('/p/step/register', pub, async (ctx) => register(ctx));
  router.get('/p/step/consent', pub, async (ctx) => consent(ctx));
  router.post('/p/step/consent', pub, async (ctx) => consent(ctx));
  router.get('/p/step/briefing', pub, async (ctx) => briefing(ctx));
  router.post('/p/step/briefing', pub, async (ctx) => briefing(ctx));
  router.post('/p/step/start', pub, async (ctx) => startSession(ctx));
  router.get('/p/step/start', pub, async (ctx) => startSession(ctx));
  router.get('/p/report/:code', pub, async (ctx) => myReport(ctx));
  require('./runtime').routes(router, mustRespondent, reSeal);
}

module.exports = {
  routes, scanLanding, verify, register, consent, briefing, startSession, testShell,
  mustRespondent, findAssignment, CONSENT_DEFAULT, MAX_OTP_TRIES
};
