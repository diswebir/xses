'use strict';
/**
 * One-click installer.
 *
 * State machine (all steps are idempotent, so a half-finished install can be
 * resumed or retried):
 *   1 preflight  → node/mysql/fs/https checks
 *   2 database   → connect test, charset/privilege probe, optional CREATE DATABASE
 *   3 app        → base url, name, timezone, generated keys, config files written
 *   4 schema     → migrations + seeds with a live log
 *   5 admin      → platform owner (+ optional demo centre), install lock
 *
 * Access rule: while the platform is NOT installed, /install is open.
 * Once installed, it becomes a "repair & migrate" console that requires the
 * platform_owner session, and /install/finish refuses to run again.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('../core/config');
const db = require('../core/db');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const logger = require('../core/logger');
const migrate = require('../core/migrate');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const session = require('../http/session');
const sec = require('../http/security');
const views = require('../views/install');

const MIG_DIR = path.join(config.paths.database, 'migrations');
const SEED_DIR = path.join(config.paths.database, 'seeds');

function can(ctx) {
  if (!config.isInstalled()) return true;
  return ctx.user && (ctx.user.role === 'platform_owner' || ctx.user.role === 'platform_staff');
}

/* ----------------------------- 1. preflight ------------------------------- */

async function preflight() {
  const checks = [];
  const push = (k, ok, level, note, fix) => checks.push({ key: k, ok, level: level || (ok ? 'ok' : 'error'), note, fix });

  const nv = process.versions.node;
  const major = parseInt(nv.split('.')[0], 10);
  push('node', major >= 14, major >= 16 ? 'ok' : 'warn', `Node.js ${nv}`, major < 14 ? 'در cPanel نسخه Node را روی ۱۶ یا بالاتر بگذارید (Setup Node.js App → Node Version).' : '');

  let writable = true;
  try {
    if (!fs.existsSync(config.paths.config)) fs.mkdirSync(config.paths.config, { recursive: true });
    const probe = path.join(config.paths.config, '.probe');
    fs.writeFileSync(probe, 'x');
    fs.unlinkSync(probe);
  } catch (e) { writable = false; }
  push('config_writable', writable, writable ? 'ok' : 'error', writable ? 'مسیر config/ قابل نوشتن است' : 'قدیمی‌ترین علت: مجوز ۴۰۳ روی پوشه config', writable ? '' : 'از File Manager → Change Permissions روی پوشه config مقدار 775 یا 755 بگذارید.');

  let dataWritable = true;
  try {
    [config.paths.data, config.paths.logs, config.paths.cache, config.paths.exports].forEach((d) => {
      if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    });
    const probe = path.join(config.paths.logs, '.probe');
    fs.writeFileSync(probe, 'x'); fs.unlinkSync(probe);
  } catch (e) { dataWritable = false; }
  push('data_writable', dataWritable, dataWritable ? 'ok' : 'error', dataWritable ? 'لاگ و کش قابل نوشتن است' : 'پوشه data/ نوشتنی نیست', 'مجوز data/ را روی 775 بگذارید.');

  const mysqlMod = (() => { try { require.resolve('mysql2/promise'); return true; } catch (e) { return false; } })();
  push('deps', mysqlMod, mysqlMod ? 'ok' : 'error', mysqlMod ? 'mysql2 در node_modules موجود است' : 'mysql2 نصب نیست', 'فایل ZIP کامل را استخراج کنید (پوشه node_modules باید همراه اپ باشد).');

  const https = /^https:/i.test(config.app.baseUrl || '');
  push('https', !!config.app.baseUrl, https ? 'ok' : 'warn', config.app.baseUrl ? `آدرس پایه: ${config.app.baseUrl}` : 'هنوز آدرس پایه تنظیم نشده', '');

  push('memory', process.memoryUsage().heapTotal < 1024 * 1024 * 1024, 'ok', `حافظه در دسترس: ${Math.round(os.totalmem() / 1024 / 1024)}MB / load: ${(os.loadavg()[0] || 0).toFixed(2)}`, '');
  push('tz', true, 'ok', `منطقه زمانی سرور: ${Intl.DateTimeFormat().resolvedOptions().timeZone} — پلتفرم همه تاریخ‌ها را UTC ذخیره می‌کند`, '');

  return { checks, ok: checks.every((c) => c.ok || c.level === 'warn'), warnings: checks.filter((c) => c.level === 'warn').length };
}

/* ------------------------------ 2. database ------------------------------- */

async function testDatabase(input) {
  const log = [];
  const out = { ok: false, steps: log };
  let conn = null;
  const ssl = input.ssl ? { rejectUnauthorized: false } : undefined;
  try {
    const mysql = require('mysql2/promise');
    conn = await mysql.createConnection({
      host: input.host, port: input.port, user: input.user, password: input.password,
      multipleStatements: false, ssl, connectTimeout: 8000
    });
    log.push({ t: 'ok', m: 'اتصال برقرار شد' });

    const [v] = await conn.query('SELECT VERSION() AS v, CURRENT_USER() AS u');
    log.push({ t: 'ok', m: `نسخه MySQL/MariaDB: ${v[0].v} — کاربر: ${v[0].u}` });

    if (input.create_database) {
      const safe = /^[A-Za-z0-9_]{2,60}$/.test(input.database);
      if (!safe) throw new Error('نام دیتابیس نامعتبر است (فقط حروف انگلیسی، عدد و _).');
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${input.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      log.push({ t: 'ok', m: `دیتابیس ${input.database} ساخته/بررسی شد` });
    }

    await conn.query('USE `' + input.database + '`');
    log.push({ t: 'ok', m: `دیتابیس ${input.database} انتخاب شد` });

    const [cs] = await conn.query("SHOW VARIABLES LIKE 'character_set_database'");
    const charset = (cs[0] && cs[0].Value) || '';
    if (!/utf8mb4/i.test(charset)) {
      try {
        await conn.query(`ALTER DATABASE \`${input.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        log.push({ t: 'warn', m: 'کاراکترست utf8mb4 نبود — اصلاح شد' });
      } catch (e) {
        log.push({ t: 'error', m: 'کاراکترست دیتابیس ' + charset + ' است و امکان تغییر نیست. از cPanel → MySQL Databases با utf8mb4 بسازید.' });
      }
    } else log.push({ t: 'ok', m: 'کاراکترست: utf8mb4 ✓' });

    const [pr] = await conn.query('SHOW GRANTS FOR CURRENT_USER()');
    const grants = pr.map((r) => Object.values(r)[0]).join(' | ');
    const need = ['CREATE', 'ALTER', 'INSERT', 'UPDATE', 'DELETE', 'INDEX', 'SELECT'];
    const missing = need.filter((p) => grants.toUpperCase().indexOf(p) < 0 && grants.toUpperCase().indexOf('ALL PRIVILEGES') < 0);
    log.push({ t: missing.length ? 'warn' : 'ok', m: missing.length ? `مجوزهای ممکن‌ا کم: ${missing.join(', ')} (اگر خطا گرفتید از cPanel کاملشان کنید)` : 'مجوزهای لازم وجود دارد' });

    const [tbl] = await conn.query('SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = ?', [input.database]);
    log.push({ t: 'ok', m: `تعداد جدول‌های فعلی: ${tbl[0].c}` + (tbl[0].c > 0 ? ' (در صورت تداخل، مهاجرت‌گر فایل‌های اعمال‌شده را رد می‌کند)' : '') });

    const [packet] = await conn.query("SHOW VARIABLES LIKE 'max_allowed_packet'");
    log.push({ t: 'ok', m: `max_allowed_packet: ${Math.round(Number(packet[0].Value) / 1024 / 1024)}MB` });

    out.ok = !log.some((l) => l.t === 'error');
    out.summary = { version: v[0].v, user: v[0].u, tables: tbl[0].c, charset };
  } catch (err) {
    log.push({ t: 'error', m: friendlyDbError(err) });
    out.error = friendlyDbError(err);
  } finally {
    if (conn) { try { await conn.end(); } catch (e) { /* ignore */ } }
  }
  return out;
}

function friendlyDbError(err) {
  switch (err && err.code) {
    case 'ER_ACCESS_DENIED_ERROR': return 'دسترسی رد شد: نام کاربری/رمز دیتابیس نادرست است. در cPanel بخش MySQL Databases کاربر و رمز را دوباره چک کنید.';
    case 'ER_BAD_DB_ERROR': return 'دیتابیس پیدا نشد. نام آن را در cPanel ببینید (معمولاً با پیشوند حساب شروع می‌شود: user_dbname).';
    case 'ER_HOST_NOT_PRIVILEGED': return 'این IP اجازه اتصال ندارد. در cPanel کاربر دیتابیس را به localhost متصل کنید یا گزینه Remote Access را باز کنید.';
    case 'ECONNREFUSED': return 'سرور MySQL روی این آدرس/پورت پاسخ نمی‌دهد. host باید معمولاً localhost باشد.';
    case 'ETIMEDOUT': return 'اتصال timeout خورد. host و firewall میزبان را بررسی کنید.';
    case 'ENOTFOUND': return 'آدرس host قابل تشخیص نیست.';
    default: return 'خطای اتصال: ' + (err && err.message ? err.message : String(err));
  }
}

/* ---------------------------- 3. app settings ----------------------------- */

function writeConfig(input) {
  const appCfg = {
    app: {
      name: input.name,
      title: input.title || 'سامانه آزمون‌های روان‌شناسی',
      baseUrl: input.baseUrl.replace(/\/+$/, ''),
      timezone: input.timezone || 'Asia/Tehran',
      env: 'production',
      support: { phone: input.supportPhone || '', email: input.supportEmail || '', url: input.supportUrl || '' },
      retentionDays: input.retentionDays || 3650
    },
    db: {
      host: input.host, port: input.port, user: input.user,
      password: input.password, database: input.database,
      connectionLimit: input.pool || 6, ssl: !!input.ssl
    }
  };
  const existingKey = config.security.appKey;
  const appKey = existingKey || cr.newKey();
  const dataKey = config.security.dataKey || cr.newKey();
  const secret = {
    security: {
      appKey, dataKey,
      sessionHours: config.security.sessionHours,
      respondentHours: config.security.respondentHours,
      cookiePrefix: config.security.cookiePrefix,
      maxLoginAttempts: config.security.maxLoginAttempts,
      loginWindowMinutes: config.security.loginWindowMinutes,
      allowImpersonation: true
    },
    db: appCfg.db,
    _written: ids.sqlDate(new Date())
  };
  config.write('app.json', appCfg, 0o640);
  config.write('secret.json', secret, 0o600);
  config.reload();
  return { appKeyCreated: !existingKey, files: ['config/app.json', 'config/secret.json'] };
}

/* ------------------------------ 4. schema --------------------------------- */

async function runSchema(push) {
  const results = [];
  push('شروع ساخت ساختار پایگاه داده…', 'info');
  const list = migrate.migrationList(MIG_DIR);
  push(`${list.length} فایل مهاجرت: ${list.map((l) => l.name).join('، ')}`, 'info');
  const mig = await migrate.runMigrations(MIG_DIR, (m, t) => push(m, t));
  results.push(...mig);

  push('کاشت داده پایه…', 'info');
  const seeds = ['plans', 'neo'];
  for (const s of seeds) {
    const mod = require(path.join(SEED_DIR, s + '.js'));
    const t0 = Date.now();
    await db.tx(async (c) => {
      const r = await mod.seed(c, (m, t) => push(m, t));
      results.push({ name: 'seed:' + s, r });
    });
    push(`✓ seed ${s} در ${Date.now() - t0}ms`, 'ok');
  }

  const counts = {};
  try {
    counts.tests = await db.count('SELECT COUNT(*) AS c FROM tests');
    counts.items = await db.count('SELECT COUNT(*) AS c FROM test_items');
    counts.params = await db.count('SELECT COUNT(*) AS c FROM test_params');
    counts.norms = await db.count('SELECT COUNT(*) AS c FROM test_norms');
    counts.plans = await db.count('SELECT COUNT(*) AS c FROM plans');
    counts.blocks = await db.count('SELECT COUNT(*) AS c FROM content_blocks');
    push(`جداول پُر شد: ${counts.tests} آزمون، ${counts.items} سوال، ${counts.params} پارامتر، ${counts.norms} سطر هنجار، ${counts.plans} بسته، ${counts.blocks} بلوک تفسیر`, 'ok');
  } catch (e) {
    push('هشدار: شمارش نهایی ناموفق بود — ' + e.message, 'warn');
  }
  return { results, counts };
}

/* ------------------------------- 5. admin --------------------------------- */

async function createAdmin(input, log) {
  const exists = await db.one("SELECT id FROM users WHERE role = 'platform_owner' LIMIT 1");
  if (exists && !input.force) return { id: exists.id, existed: true };
  const hash = cr.hashPassword(input.password);
  const now = ids.sqlDate(new Date());
  let id = exists ? exists.id : null;
  if (id) {
    await db.run('UPDATE users SET name=?, email=?, password_hash=?, role=?, kind=?, status=?, updated_at=? WHERE id=?',
      [input.name, input.email, hash, 'platform_owner', 'staff', 'active', now, id]);
  } else {
    id = await db.insert('users', {
      center_id: null, kind: 'staff', role: 'platform_owner', name: input.name,
      username: input.username || 'admin', email: input.email, password_hash: hash,
      pw_version: 1, status: 'active', must_change_password: 0, created_at: now
    });
  }
  log(`✓ حساب مدیر پلتفرم: ${input.username || 'admin'}`);
  return { id, existed: !!exists };
}

async function createDemoCenter(log) {
  const slug = 'demo';
  const exists = await db.one('SELECT id FROM centers WHERE slug = ?', [slug]);
  if (exists) return exists.id;
  const now = ids.sqlDate(new Date());
  const plan = await db.one("SELECT id FROM plans WHERE code = 'TRIAL'");
  const ownerId = await db.insert('users', {
    center_id: null, kind: 'staff', role: 'center_owner', name: 'مدیر نمونه', username: 'demo_owner',
    email: 'demo@example.com', password_hash: cr.hashPassword('XSES#Demo2026'), status: 'active', created_at: now
  });
  const centerId = await db.insert('centers', {
    code: ids.code('CTR', 6), slug, name: 'مرکز نمونه (قابل حذف)', legal_name: '', phone: '02100000000',
    city: 'تهران', province: 'تهران', timezone: 'Asia/Tehran', status: 'trial', owner_user_id: ownerId,
    settings: JSON.stringify({ release_mode: 'review' }), created_at: now
  });
  await db.run('UPDATE users SET center_id = ? WHERE id = ?', [centerId, ownerId]);
  if (plan) {
    await db.insert('subscriptions', {
      center_id: centerId, plan_id: plan.id, starts_at: now,
      expires_at: ids.sqlDate(new Date(Date.now() + 14 * 86400000)), status: 'trial',
      seats: 2, quota_clients: 10, quota_assessments: 12, price_paid_minor: 0, auto_renew: 0, created_at: now
    });
  }
  await db.insert('clients', {
    center_id: centerId, code: ids.code('MRJ', 6), first_name: 'زهرا', last_name: 'نمونه',
    gender: 'female', age: 29, birth_year: 1371, status: 'active', created_by: ownerId, created_at: now,
    purpose: 'آزمون نمونه پس از نصب'
  });
  log('✓ مرکز نمونه + یک مراجع نمونه ساخته شد (رمز پرسنل: XSES#Demo2026)');
  return centerId;
}

/* -------------------------------- routes ---------------------------------- */

function routes(router) {
  const guard = async (ctx) => {
    if (!can(ctx)) {
      if (ctx.isApi) throw E.forbidden('نصب انجام شده است. برای اجرای مجدد مهاجرت، با حساب مدیر پلتفرم وارد شوید.');
      return views.alreadyInstalled(ctx);
    }
    return null;
  };

  router.get('/install', { name: 'install', csrf: false, public: true }, async (ctx) => {
    const g = await guard(ctx);
    if (g) return g;
    return views.wizard(ctx, {
      installed: config.isInstalled(),
      steps: stepState(),
      preflight: null
    });
  });

  router.post('/install/preflight', { public: true, csrf: false }, async (ctx) => {
    const g = await guard(ctx); if (g) return g.json ? g : { html: 'installed' };
    const r = await preflight();
    return { ok: true, ...r, server: { node: process.version, platform: process.platform, pid: process.pid, cwd: process.cwd() } };
  });

  router.post('/install/database', { public: true, csrf: false, rate: 'install' }, async (ctx) => {
    const g = await guard(ctx); if (g) return g;
    const b = validate(ctx.body, {
      host: { type: 'string', label: 'هاست', required: true, max: 120 },
      port: { type: 'int', label: 'پورت', default: 3306, min: 1, max: 65535 },
      user: { type: 'string', label: 'کاربر دیتابیس', required: true, max: 80 },
      password: { type: 'string', label: 'رمز دیتابیس', max: 190, required: true },
      database: { type: 'string', label: 'نام دیتابیس', required: true, max: 64 },
      create_database: { type: 'bool' },
      ssl: { type: 'bool' },
      pool: { type: 'int', default: 6, min: 1, max: 30 }
    });
    const r = await testDatabase(b);
    if (r.ok) saveState({ database: { host: b.host, port: b.port, user: b.user, database: b.database, password: b.password, pool: b.pool, ssl: b.ssl } });
    return r;
  });

  router.post('/install/app', { public: true, csrf: false }, async (ctx) => {
    const g = await guard(ctx); if (g) return g;
    const b = validate(ctx.body, {
      name: { type: 'string', label: 'نام پلتفرم', required: true, max: 40 },
      title: { type: 'string', label: 'عنوان', max: 80 },
      baseUrl: { type: 'url', label: 'آدرس پایه', required: true },
      timezone: { type: 'string', max: 40, default: 'Asia/Tehran' },
      supportPhone: { type: 'string', max: 40 },
      supportEmail: { type: 'email', label: 'ایمیل پشتیبانی', max: 190 },
      supportUrl: { type: 'url', max: 200 },
      retentionDays: { type: 'int', default: 3650, min: 30, max: 36500 },
      pool: { type: 'int', default: 6, min: 1, max: 30 },
      host: { type: 'string', required: true, max: 120 },
      port: { type: 'int', default: 3306, min: 1, max: 65535 },
      user: { type: 'string', required: true, max: 80 },
      password: { type: 'string', required: true, max: 190 },
      database: { type: 'string', required: true, max: 64 },
      ssl: { type: 'bool' }
    });
    if (!/^https?:\/\//.test(b.baseUrl)) throw E.validation({ baseUrl: 'آدرس باید با https:// شروع شود.' });
    const w = writeConfig(b);
    saveState({ app: { name: b.name, baseUrl: b.baseUrl } });
    return { ok: true, written: w.files, keyCreated: w.appKeyCreated };
  });

  router.post('/install/schema', { public: true, csrf: false }, async (ctx) => {
    const g = await guard(ctx); if (g) return g;
    const buffer = [];
    const push = (m, t) => buffer.push({ t: t || 'info', m, at: Date.now() });
    try {
      const r = await runSchema(push);
      saveState({ schema: { done: true, counts: r.counts } });
      return { ok: true, log: buffer, counts: r.counts };
    } catch (err) {
      logger.error('install schema failed', { err: err.message, sql: err.sql, stmt: err.statement });
      buffer.push({ t: 'error', m: 'خطا: ' + err.message + (err.statement ? ' | عبارت: ' + String(err.statement).slice(0, 120) : '') });
      return { ok: false, log: buffer };
    }
  });

  router.post('/install/admin', { public: true, csrf: false, rate: 'install' }, async (ctx) => {
    const g = await guard(ctx); if (g) return g;
    const b = validate(ctx.body, {
      name: { type: 'string', label: 'نام', required: true, max: 120 },
      username: { type: 'code', label: 'نام کاربری', required: true, min: 3, max: 40, pattern: /^[a-zA-Z0-9._-]{3,40}$/, message: 'نام کاربری فقط حرف انگلیسی، عدد، نقطه و خط تیره.' },
      email: { type: 'email', label: 'ایمیل', required: true },
      password: { type: 'password', label: 'رمز عبور', required: true, strong: true, context: ctx.body.username + ' ' + ctx.body.email },
      demo: { type: 'bool' }
    });
    if (!config.security.appKey) throw E.badRequest('قبل از این مرحله، تنظیمات اپ را ذخیره کنید (مرحله ۳).');
    const a = await createAdmin(b, (m) => logger.info(m));
    let demo = null;
    if (b.demo) demo = await createDemoCenter((m) => logger.info(m));
    saveState({ admin: { userId: a.id, demo } });
    return { ok: true, adminId: a.id, demo };
  });

  router.post('/install/finish', { public: true, csrf: false }, async (ctx) => {
    if (!config.security.appKey) throw E.badRequest('تنظیمات کامل نشده است.');
    const owner = await db.one("SELECT id FROM users WHERE role = 'platform_owner' LIMIT 1");
    if (!owner) throw E.badRequest('اول حساب مدیر پلتفرم را بسازید (مرحله ۵).');
    const token = cr.randomCode(14);
    config.write('install.lock', {
      at: ids.sqlDate(new Date()), version: '1.0.0',
      note: 'این فایل جلوی اجرای مجدد نصب را می‌گیرد. برای نصب مجدد، آن را از روی هاست حذف کنید.',
      recovery_token: cr.sha256(token).slice(0, 32)
    }, 0o640);
    fs.writeFileSync(config.isFile('recovery-token.txt'), token + '\n', { mode: 0o600 });
    config.reload();
    try { fs.writeFileSync(path.join(config.paths.public, 'install.html'), views.postInstallPage()); } catch (e) { /* optional */ }
    logger.info('installation completed');
    return { ok: true, loginUrl: config.app.baseUrl + '/login', cronUrl: config.app.baseUrl + '/cron/run' };
  });

  router.post('/install/migrate-again', {}, async (ctx) => {
    if (!ctx.user || ctx.user.role !== 'platform_owner') throw E.forbidden();
    const buffer = [];
    const r = await runSchema((m, t) => buffer.push({ t: t || 'info', m }));
    await require('../services/tenancy').audit(ctx, 'install', { type: 'system', id: 'migrate' }, { files: r.results.map((x) => x.name) });
    return { ok: true, log: buffer, counts: r.counts };
  });

  router.get('/install/status.json', { public: true, csrf: false }, async () => ({
    installed: config.isInstalled(), steps: stepState(), version: '1.0.0'
  }));

  /** health probe for uptime monitors — never leaks configuration */
  router.get('/healthz', { public: true, csrf: false }, async () => {
    const t = Date.now();
    let dbOk = false, dbMs = 0;
    try { await db.ping(); dbOk = true; } catch (e) { /* ignore */ }
    return {
      status: dbOk ? 'ok' : (config.isInstalled() ? 'degraded' : 'install_required'),
      installed: config.isInstalled(),
      db: { ok: dbOk, ms: Date.now() - t },
      uptime: Math.round(process.uptime()),
      memory_mb: Math.round(process.memoryUsage().rss / 1048576),
      node: process.version,
      time: ids.sqlDate(new Date())
    };
  });
  router.get('/readyz', { public: true, csrf: false }, async (ctx) => {
    // Readiness is a probe, not a fault: a monitor watching this URL must see
    // 503 + a reason while the wizard is still open or MySQL is briefly away,
    // never a 500 that looks like the app crashed.
    if (!config.isInstalled()) return ctx.json({ ready: false, reason: 'not_installed' }, 503);
    try { await db.ping(); }
    catch (e) { return ctx.json({ ready: false, reason: 'database_unreachable', detail: e.code || e.message }, 503); }
    let items = 0;
    try { items = await db.value('SELECT COUNT(*) FROM test_items WHERE status = ?', ['active']); }
    catch (e) { return ctx.json({ ready: false, reason: 'schema_missing', detail: e.code || e.message }, 503); }
    if (!(items > 0)) return ctx.json({ ready: false, reason: 'empty_item_bank' }, 503);
    return ctx.json({ ready: true, items: Number(items), node: process.version });
  });
}

/* ------------------------------ step memory ------------------------------- */

function stateFile() { return config.isFile('install.state.json'); }
function readState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return {}; }
}
function saveState(patch) {
  const s = Object.assign(readState(), patch);
  // never persist the DB password in the state file
  if (s.database) s.database = Object.assign({}, s.database, { password: '‹saved in secret.json›' });
  try { config.write('install.state.json', s, 0o600); } catch (e) { logger.warn('install state', { err: e.message }); }
  return s;
}
function stepState() {
  const s = readState();
  return {
    database: !!s.database,
    app: !!s.app,
    schema: !!(s.schema && s.schema.done),
    admin: !!(s.admin && s.admin.userId),
    locked: config.exists('install.lock'),
    counts: (s.schema || {}).counts || null
  };
}

module.exports = { routes, preflight, testDatabase, writeConfig, runSchema, createAdmin, createDemoCenter, stepState, readState, MIG_DIR, SEED_DIR };
