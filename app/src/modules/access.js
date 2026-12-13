'use strict';
/** Authentication: staff/platform login, logout, password change, MFA (TOTP). */

const crypto = require('crypto');
const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const session = require('../http/session');
const sec = require('../http/security');
const tenancy = require('../services/tenancy');
const views = require('../views/auth');

const ROLES = ['platform_owner', 'platform_staff', 'center_owner', 'psychologist', 'receptionist'];

function totp(secret, step) {
  const t = Math.floor(Date.now() / 1000 / (step || 30));
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(t / 0x100000000), 0);
  buf.writeUInt32BE(t % 0x100000000, 4);
  const key = Buffer.from(String(secret).replace(/[^A-Z2-7]/gi, '').toUpperCase(), 'base32');
  if (!key.length) return null;
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const off = hmac[19] & 0xf;
  const code = ((hmac[off] << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3]) & 0x7fffffff;
  return String(code % 1000000).padStart(6, '0');
}

function verifyTotp(secret, code) {
  const c = String(code || '').replace(/\D/g, '');
  if (c.length !== 6) return false;
  return cr.safeEqual(c, totp(secret, 30) || '') || cr.safeEqual(c, totp(secret, 60) || '');
}

async function findUser(identifier) {
  const id = String(identifier || '').trim().toLowerCase();
  if (!id) return null;
  return db.one(
    `SELECT u.*, c.slug AS center_slug, c.name AS center_name, c.status AS center_status
     FROM users u LEFT JOIN centers c ON c.id = u.center_id
     WHERE (u.username = ? OR u.email = ?) AND u.kind = 'staff' LIMIT 1`,
    [id, id]
  );
}

async function login(ctx) {
  const b = validate(ctx.body, {
    identifier: { type: 'string', label: 'نام کاربری', max: 190 },
    password: { type: 'string', label: 'رمز عبور', max: 200 },
    code: { type: 'string', label: 'کد دومرحله‌ای', max: 10 }
  });
  if (!b.identifier || !b.password) throw E.validation({ identifier: 'نام کاربری و رمز عبور را وارد کنید.' });
  await sec.assertNotLocked(b.identifier, ctx.ip);
  const u = await findUser(b.identifier);
  const okPw = u && cr.verifyPassword(b.password, u.password_hash);
  if (!u || !okPw) {
    await sec.noteLoginAttempt(b.identifier, ctx.ip, false);
    await tenancy.audit({ user: null, center: null, ip: ctx.ip, ua: ctx.ua, path: ctx.path }, 'login_fail', { type: 'user', id: b.identifier.slice(0, 40) }, { via: 'web' });
    throw E.unauthorized('نام کاربری یا رمز عبور نادرست است.');
  }
  if (u.status !== 'active') throw E.forbidden('حساب شما غیرفعال یا در انتظار تأیید است.');
  if (u.locked_until && new Date(String(u.locked_until).replace(' ', 'T') + 'Z') > new Date()) {
    throw E.locked('حساب موقتاً قفل است. پس از دقایقی دوباره تلاش کنید.');
  }
  if (u.mfa_secret) {
    if (!b.code) {
      ctx.loginStage = 'mfa';
      ctx.identifier = b.identifier;
      throw Object.assign(E.unauthorized('کد دومرحله‌ای را وارد کنید.'), { mfa: true });
    }
    if (!verifyTotp(u.mfa_secret, b.code)) {
      await sec.noteLoginAttempt(b.identifier, ctx.ip, false);
      throw E.unauthorized('کد دومرحله‌ای معتبر نیست.');
    }
  }
  await sec.noteLoginAttempt(b.identifier, ctx.ip, true);
  const s = await session.create({ id: u.id, center_id: u.center_id, role: u.role }, {
    ip: ctx.ip, ua: ctx.ua, fingerprint: sec.clientFingerprint(ctx),
    hours: u.role === 'platform_owner' ? 6 : config.security.sessionHours
  });
  session.setCookie(ctx, s.token, s.hours);
  await db.run('UPDATE users SET last_login_at = NOW(), last_ip = ?, failed_count = 0 WHERE id = ?', [(ctx.ip || '').slice(0, 45), u.id]);
  const user = {
    id: u.id, name: u.name, username: u.username, email: u.email, role: u.role,
    center_id: u.center_id, center_name: u.center_name, center_slug: u.center_slug,
    mfa: !!u.mfa_secret, pw_version: u.pw_version || 1
  };
  ctx.user = user;
  await tenancy.audit(ctx, 'login', { type: 'user', id: u.id });
  return user;
}

async function logout(ctx) {
  const token = ctx.cookies[session.COOKIE()];
  if (ctx.user) await tenancy.audit(ctx, 'logout', { type: 'user', id: ctx.user.id });
  await session.destroy(token);
  ctx.res.clear(session.COOKIE());
}

/** middleware: require an authenticated staff user */
function authen(opts) {
  const o = opts || {};
  return async function (ctx) {
    const s = await session.read(ctx);
    if (!s) {
      if (o.api || wantsJson(ctx)) throw E.unauthorized('نشست شما پایان یافته است. دوباره وارد شوید.');
      ctx.redirectTo = ctx.path + (ctx.url.search || '');
      throw Object.assign(E.unauthorized(), { redirect: '/login' });
    }
    ctx.session = s;
    ctx.user = s.user;
    if (o.roles && o.roles.length && !o.roles.includes(s.user.role)) {
      if (s.user.role === 'receptionist' && o.roles.includes('psychologist')) {
        throw E.forbidden('این بخش فقط برای روان‌شناس یا مدیر مرکز است.');
      }
      throw E.forbidden('نقش شما اجازه دسترسی به این بخش را ندارد.');
    }
    if (o.platform && s.user.role !== 'platform_owner' && s.user.role !== 'platform_staff') throw E.forbidden();
    if (o.center) await tenancy.bind(ctx, o.centerQuery ? ctx.query.center_id : null);
    return true;
  };
}

function wantsJson(ctx) {
  return (ctx.path.startsWith('/api/') && !ctx.path.startsWith('/api/html')) ||
    String(ctx.headers.accept || '').indexOf('application/json') >= 0 ||
    ctx.headers['x-requested-with'] === 'XMLHttpRequest' ||
    ctx.method === 'POST' && ctx.path.indexOf('/api/') === 0;
}

async function changePassword(ctx) {
  const b = validate(ctx.body, {
    current: { type: 'string', label: 'رمز فعلی', max: 200 },
    next: { type: 'password', label: 'رمز جدید', required: true, strong: true, context: (ctx.user.email || '') + (ctx.user.username || '') },
    next2: { type: 'string', label: 'تکرار رمز', max: 200 }
  });
  if (b.next !== b.next2) throw E.validation({ next2: 'تکرار رمز جدید مطابقت ندارد.' });
  const u = await db.one('SELECT * FROM users WHERE id = ?', [ctx.user.id]);
  if (!u || !cr.verifyPassword(b.current || '', u.password_hash)) throw E.validation({ current: 'رمز فعلی نادرست است.' });
  await db.run('UPDATE users SET password_hash = ?, pw_version = pw_version + 1, updated_at = NOW() WHERE id = ?', [cr.hashPassword(b.next), u.id]);
  await session.destroyUserSessions(u.id);
  await tenancy.audit(ctx, 'user.password', { type: 'user', id: u.id });
  return true;
}

function routes(router, V) {
  router.get('/login', { name: 'login', public: true, csrf: false }, async (ctx) => {
    if (ctx.user) return ctx.redirect('/');
    return V.loginPage(ctx);
  });
  router.post('/login', { name: 'doLogin', public: true, csrf: false, limit: { key: 'login', capacity: 12, refill: 300 } }, async (ctx) => {
    const u = await login(ctx);
    if (ctx.isApi) return ctx.json({ ok: true, user: u });
    const dest = u.role === 'platform_owner' || u.role === 'platform_staff' ? '/platform' : '/center';
    ctx.flash = { type: 'ok', text: 'خوش آمدید ' + (u.name || u.username) };
    return ctx.redirect(dest);
  });
  router.get('/auth/logout', { name: 'logout' }, async (ctx) => {
    await logout(ctx);
    ctx.flash = { type: 'info', text: 'از حساب خود خارج شدید.' };
    return ctx.redirect('/login');
  });
  router.post('/auth/password', {}, async (ctx) => {
    await changePassword(ctx);
    ctx.flash = { type: 'ok', text: 'رمز عوض شد. دوباره وارد شوید.' };
    return ctx.redirect('/login');
  });
  router.get('/api/v1/me', { api: true }, async (ctx) => ({
    user: ctx.user, center: ctx.center ? { id: ctx.center.id, name: ctx.center.name, slug: ctx.center.slug, status: ctx.center.status } : null,
    app: { name: config.app.name, version: '1.0.0', installed: config.isInstalled() }
  }));
}

module.exports = { routes, login, logout, authen, findUser, totp, verifyTotp, wantsJson, ROLES };
