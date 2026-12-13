#!/usr/bin/env node
'use strict';
/**
 * Verify a built package before it is uploaded to a host.
 *
 *   node tools/verify.js                  check both archives in dist/
 *   node tools/verify.js dist/my.zip      check a specific file
 *
 * It re-reads the ZIP the way an unzip tool would (central directory + CRC per
 * entry), syntax-compiles every JavaScript file inside it, proves that the
 * secrets and runtime state did not get packaged, checks the UTF-8/Persian
 * text is intact, and compares sizes against dist/manifest.json.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { readZip, extract } = require('./_zip');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const C = process.stdout.isTTY ? { g: '\x1b[32m', r: '\x1b[31m', y: '\x1b[33m', b: '\x1b[36m', d: '\x1b[2m', x: '\x1b[0m' } : { g: '', r: '', y: '', b: '', d: '', x: '' };

const REQUIRED_CPANEL = [
  'app.js', 'server.js', 'package.json', 'package-lock.json', '.htaccess',
  'src/http/server.js', 'src/core/config.js', 'src/domain/neo-bank.js',
  'src/views/layout.js', 'src/modules/install.js',
  'public/css/app.css', 'public/css/print.css', 'public/js/app.js', 'public/js/respondent.js', 'public/img/favicon.svg',
  'database/migrations/001_core.sql', 'database/migrations/002_assessment.sql', 'database/migrations/003_results.sql',
  'database/seeds/neo.js', 'database/seeds/plans.js',
  'config/app.example.json', 'config/secret.example.json',
  'node_modules/mysql2/package.json', 'node_modules/qrcode-generator/package.json',
  'INSTALL-FA.md', 'RUNBOOK-FA.md', 'USER-GUIDE-FA.md', 'README-deploy-first.txt'
];
const REQUIRED_FULL = [
  'app/app.js', 'app/package.json', 'docs/00-PLAN.md', 'tools/build-package.js',
  'tools/doctor.js', 'tools/verify.js', 'tools/readability.js', 'tests/http-smoke.js',
  'README.md', 'AGENTS.md', 'docs/INSTALL-FA.md', 'docs/RUNBOOK-FA.md', 'docs/USER-GUIDE-FA.md',
  'docs/01-BLUEPRINT.md', 'docs/02-DB-SCHEMA.md', 'tools/gen-schema-doc.js', 'tools/neo-import.js'
];
// anything matching these means a private or machine-local file leaked into the bundle
const FORBIDDEN = [
  /(^|\/)config\/(app|secret)\.json$/, /(^|\/)install\.lock$/, /(^|\/)\.git(\/|$)/,
  /(^|\/)\.env/, /\.log$/, /(^|\/)data\/uploads\//, /(^|\/)id_rsa/, /node_modules\/\.bin\//
];
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;

let fails = 0, warns = 0, oks = 0;
function ok(n, d) { oks++; console.log('  ' + C.g + '✓' + C.x + ' ' + n + (d ? '  ' + C.d + String(d).slice(0, 90) + C.x : '')); }
function warn(n, d) { warns++; console.log('  ' + C.y + '!' + C.x + ' ' + n + (d ? '  ' + C.d + String(d).slice(0, 90) + C.x : '')); }
function bad(n, d) { fails++; console.log('  ' + C.r + '✗' + C.x + ' ' + n + (d ? '  ' + d : '')); }

function sha256(buf) { return crypto.createHash('sha256').digest ? crypto.createHash('sha256').update(buf).digest('hex') : ''; }

function isText(name) {
  return /\.(js|json|css|html|md|txt|sql|svg|htaccess|yml|yaml)$|(^|\/)\./.test(name);
}

function verify(file, manifest) {
  console.log('\n' + C.b + path.basename(file) + C.x);
  if (!fs.existsSync(file)) { bad('فایل وجود ندارد', file); return; }
  const buf = fs.readFileSync(file);
  let zip;
  try { zip = readZip(buf); }
  catch (e) { bad('ZIP خوانده نشد', e.message); return; }
  ok('ساختار ZIP', zip.count + ' فایل · ' + (buf.length / 1048576).toFixed(2) + ' MB');

  const names = zip.entries.map((e) => e.name);
  const byName = {};
  zip.entries.forEach((e) => { byName[e.name] = e; });
  const dup = names.filter((n, i) => names.indexOf(n) !== i);
  if (dup.length) bad('نام تکراری در ZIP', dup.slice(0, 5).join(', '));
  else ok('بدون نام تکراری');

  /* integrity: inflate + CRC every entry */
  let broken = 0, bytes = 0, textProblems = 0, cjk = [], jsFail = 0, jsOk = 0;
  const placeholders = []; // docs that shipped as build-time stubs
  let noteText = '';
  for (const e of zip.entries) {
    let data;
    try { data = extract(buf, e); }
    catch (err) { broken++; if (broken < 4) bad('فایل خراب: ' + e.name, err.message); continue; }
    bytes += data.length;
    if (!isText(e.name)) continue;
    // Third-party code is not ours to police: iconv-lite legitimately ships
    // latin-1 source, and vendor files can contain any byte. Only our own text
    // has to be clean UTF-8 with no CJK.
    const vendored = e.name.indexOf('node_modules/') >= 0;
    const str = data.toString('utf8');
    if (!vendored && str.indexOf('\ufffd') >= 0) { textProblems++; if (textProblems < 4) bad('UTF-8 خراب: ' + e.name); }
    const m = CJK.exec(str);
    if (m && !vendored) cjk.push(e.name + ' → ' + m[0]);
    // A shipped guide must be a real guide. build-package.js refuses to stub
    // them, but a hand-assembled zip or a truncated upload must not pass here.
    if (!vendored && /\.(md|txt)$/.test(e.name)) {
      const stubText = /نباید در بسته|placeholder|TODO|FIXME|این فایل باید/i.test(str);
      const tooShort = /\.md$/.test(e.name) && data.length < 1024; // .md guides must be real documents
      if (stubText || tooShort) placeholders.push(e.name + (tooShort ? ' (' + data.length + ' B)' : ' (stub text)'));
      if (e.name === 'README-deploy-first.txt') noteText = str;
    }
    if (/\.js$/.test(e.name) && !/node_modules/.test(e.name)) {
      try { new vm.Script(data, { filename: e.name }); jsOk++; }
      catch (err) { jsFail++; bad('سینتکس جاوااسکریپت: ' + e.name, String(err.message).split('\n')[0]); }
    }
  }
  if (broken) bad(broken + ' فایل خراب/نخواندنی');
  else ok('CRC و inflate همه فایل‌ها درست است', (bytes / 1048576).toFixed(2) + ' MB پس از استخراج');
  if (textProblems) bad('فایل با UTF-8 نادرست: ' + textProblems);
  else ok('همه متن‌ها UTF-8 معتبر');
  if (jsFail) bad(jsFail + ' فایل JS با خطای سینتکس');
  else ok('کد جاوااسکریپت کامپایل شد', jsOk + ' فایل برنامه');
  if (cjk.length) bad('کاراکتر چینی/ژاپنی در متن‌ها (نباید باشد): ' + cjk.length, cjk.slice(0, 6).join(' | '));
  else ok('بدون کاراکتر CJK (متن فقط فارسی/لاتین)');
  if (placeholders.length) bad('فایل راهنمای ناقص/جای‌نما: ' + placeholders.length, placeholders.slice(0, 6).join(' | '));
  else ok('راهنماهای بسته کامل هستند');
  // the deploy note is the first thing a host admin opens: it has to name the wizard
  if (noteText) {
    if (/\/install/.test(noteText) && /XSES/.test(noteText)) ok('یادداشت نصب، ویزارد را معرفی می‌کند');
    else bad('یادداشت نصب، آدرس /install یا نام محصول را ندارد');
  }

  /* leaks */
  const leaked = names.filter((n) => FORBIDDEN.some((rx) => rx.test(n)));
  if (leaked.length) bad('فایل خصوصی در بسته است: ' + leaked.slice(0, 6).join(', '), 'این‌ها نباید هرگز آپلود شوند (کلیدها و داده واقعی).');
  else ok('بدون کلید، config واقعی، دیتابیس یا log');

  /* required */
  const req = /cpanel/.test(path.basename(file)) ? REQUIRED_CPANEL : REQUIRED_FULL;
  const reqNames = /cpanel/.test(path.basename(file)) ? req : req.map((r) => r);
  const miss = reqNames.filter((r) => names.indexOf(r) < 0);
  if (miss.length) bad('فایل ضروری غایب: ' + miss.join(', '));
  else ok('هر ' + reqNames.length + ' فایل ضروری موجود');

  /* manifest */
  if (manifest) {
    const key = Object.keys(manifest.packages || {}).filter((k) => manifest.packages[k].file === path.basename(file))[0];
    if (!key) warn('در manifest.json ثبت نشده', 'tools/build-package.js را دوباره اجرا کنید');
    else {
      const rec = manifest.packages[key];
      const h = sha256(buf);
      if (h !== rec.sha256) bad('sha256 با manifest نمی‌خواند', rec.sha256.slice(0, 16) + '… ≠ ' + h.slice(0, 16) + '…');
      else ok('sha256 مطابق manifest', h.slice(0, 24) + '…');
      if (rec.files !== zip.count) warn('تعداد فایل با manifest فرق دارد', rec.files + ' vs ' + zip.count);
    }
  }

  /* size guardrail for cPanel uploads */
  if (buf.length > 60 * 1048576) warn('حجم بسته زیاد است', (buf.length / 1048576).toFixed(1) + ' MB — سقف آپلود File Manager را چک کنید');
  else ok('حجم برای آپلود cPanel مناسب', (buf.length / 1048576).toFixed(2) + ' MB');

  return { files: zip.count, bytes: buf.length };
}

function main() {
  const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const targets = args.length ? args : [path.join(DIST, 'xses-cpanel-install.zip'), path.join(DIST, 'xses-full.zip')];
  const mf = path.join(DIST, 'manifest.json');
  let manifest = null;
  if (fs.existsSync(mf)) {
    try { manifest = JSON.parse(fs.readFileSync(mf, 'utf8')); }
    catch (e) { console.log(C.y + '! manifest.json خراب: ' + e.message + C.x); }
  } else warn('manifest.json پیدا نشد', 'ابتدا node tools/build-package.js');
  if (manifest) console.log('\n' + C.b + 'XSES ' + manifest.version + C.x + '  built ' + String(manifest.built).slice(0, 19) + '  deps: ' + (Array.isArray(manifest.dependencies) ? manifest.dependencies : Object.keys(manifest.dependencies || {})).join(', '));

  targets.forEach((t) => verify(t, manifest));

  console.log('\n' + (fails ? C.r : C.g) + (fails ? 'بسته آماده آپلود نیست — ' + fails + ' ایراد' : 'بسته سالم است ✓') + C.x +
    '  ·  ' + oks + ' بررسی درست، ' + warns + ' هشدار، ' + fails + ' خطا\n');
  process.exit(fails ? 1 : 0);
}

main();
