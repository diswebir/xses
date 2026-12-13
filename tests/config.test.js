'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

/** کانفیگ را با پوشه داده موقت دوباره require می‌کند (DATA_DIR در زمان require خوانده می‌شود) */
function freshConfig(dir, env) {
  for (const k of Object.keys(require.cache)) if (k.includes(path.sep + 'server' + path.sep)) delete require.cache[k];
  process.env.RAZI_DATA_DIR = dir;
  for (const [k, v] of Object.entries(env || {})) process.env[k] = v;
  return require('../server/config');
}
function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'razi-cfg-' + tag + '-')); }

test('config: پوشه داده و محافظ‌های وب ساخته می‌شوند', () => {
  const dir = tmp('guard');
  const cfg = freshConfig(dir, {});
  assert.strictEqual(cfg.isWritable(), true);
  assert.ok(fs.existsSync(path.join(dir, '.htaccess')), '.htaccess ریشه data');
  const deny = fs.readFileSync(path.join(dir, '.htaccess'), 'utf8');
  assert.ok(/Require all denied/.test(deny) && /Deny from all/.test(deny), deny);
  for (const sub of ['db', 'logs', 'reports']) {
    assert.ok(fs.existsSync(path.join(dir, sub)), 'پوشه ' + sub);
    assert.ok(fs.existsSync(path.join(dir, sub, '.htaccess')), '.htaccess در ' + sub);
    assert.ok(fs.existsSync(path.join(dir, sub, 'index.html')), 'index.html خالی در ' + sub);
  }
  //幂等: اجرای دوم چیزی را خراب نکند
  const before = fs.readFileSync(path.join(dir, '.htaccess'), 'utf8');
  cfg.ensureDataDir();
  assert.strictEqual(fs.readFileSync(path.join(dir, '.htaccess'), 'utf8'), before);
});

test('config: نوشتن و خواندن config.json (mode 600)', () => {
  const dir = tmp('write');
  const cfg = freshConfig(dir, {});
  cfg.writeConfigFile({ installed: true, driver: 'mysql', appName: 'رازی', mysql: { host: 'h1', user: 'u1', database: 'd1', prefix: 'x_' } });
  const st = fs.statSync(cfg.CONFIG_FILE);
  assert.strictEqual(st.mode & 0o777, 0o600, 'مجوز ۶۰۰: ' + (st.mode & 0o777).toString(8));
  const c = cfg.get();
  assert.strictEqual(c.installed, true);
  assert.strictEqual(c.driver, 'mysql');
  assert.strictEqual(c.mysql.host, 'h1', 'ادغام با DEFAULTS بدون از‌دست‌رفتن کلیدهای دیگر');
  assert.strictEqual(c.mysql.port, 3306, 'پیش‌فرض mysql.port حفظ شد');
  assert.strictEqual(c.jwtTtlHours, 8);
});

test('config: env بر کانفیگ اولویت دارد و driver=auto درست تصمیم می‌گیرد', () => {
  const dir = tmp('env');
  let cfg = freshConfig(dir, { RAZI_DRIVER: 'auto', RAZI_DB_USER: '' });
  assert.strictEqual(cfg.get().driver, 'file', 'بدون کاربر mysql → file');
  cfg = freshConfig(dir, { RAZI_DRIVER: 'auto', RAZI_DB_USER: 'razi_u', RAZI_DB_NAME: 'razi_db', RAZI_DB_PREFIX: 'p9_', RAZI_PORT: '4123' });
  const c = cfg.get();
  assert.strictEqual(c.driver, 'mysql');
  assert.strictEqual(c.mysql.database, 'razi_db');
  assert.strictEqual(c.mysql.prefix, 'p9_');
  assert.strictEqual(c.port, 4123);
});

test('config: فایل کانفیگ خراب → کرش نمی‌کند و به env برمی‌گردد', () => {
  const dir = tmp('broken');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), '{not json');
  const cfg = freshConfig(dir, { RAZI_DRIVER: 'file' });
  const c = cfg.get();
  assert.strictEqual(c.driver, 'file');
  assert.strictEqual(c.installed, false, 'کانفیگ ناشناخته = نصب‌نشده');
});

test('config: secret پیش‌فرض ضعیف است و باید تنظیم شود (هشدار cPanel)', () => {
  const dir = tmp('secret');
  const cfg = freshConfig(dir, { RAZI_SECRET: '' });
  const c = cfg.get();
  assert.ok((c.secret || '').length >= 32, 'برای JWT حتماً کلید بلند تولید می‌شود');
  assert.ok(c.reportSecret && c.reportSecret !== c.secret, 'کلید گزارش جدا از کلید نشست است');
  const cfg2 = freshConfig(dir, { RAZI_SECRET: 'a'.repeat(48), RAZI_REPORT_SECRET: 'b'.repeat(40) });
  const c2 = cfg2.get();
  assert.strictEqual(c2.secret, 'a'.repeat(48));
  assert.strictEqual(c2.reportSecret, 'b'.repeat(40));
});

test('config: installed فقط با true صریح در فایل ست می‌شود', () => {
  const dir = tmp('installed');
  const cfg = freshConfig(dir, {});
  cfg.writeConfigFile({ driver: 'file', installed: 'yes' });
  assert.strictEqual(cfg.get().installed, false, 'رشته truthy نباید نصب‌شده تلقی شود');
  cfg.writeConfigFile({ driver: 'file', installed: true });
  assert.strictEqual(cfg.get().installed, true);
});

test('config:basePath بدون اسلش انتهایی و ROOT/CONFIG_FILE درست‌اند', () => {
  const dir = tmp('base');
  const cfg = freshConfig(dir, { RAZI_BASE_PATH: '/razi/' });
  const c = cfg.get();
  assert.strictEqual(c.basePath, '/razi/', 'همان چیزی که کاربر نوشته (کد اسلش را مدیریت می‌کند)');
  assert.ok(fs.existsSync(cfg.ROOT), 'ROOT وجود دارد');
  assert.strictEqual(cfg.CONFIG_FILE, path.join(dir, 'config.json'));
  assert.strictEqual(cfg.DATA_DIR, path.resolve(dir));
});
