#!/usr/bin/env node
'use strict';
/**
 * Build the two delivery archives.
 *
 *   node tools/build-package.js                both packages
 *   node tools/build-package.js --only cpanel   only the ready-to-upload one
 *   node tools/build-package.js --only full
 *   node tools/build-package.js --list          print what would be included
 *
 * dist/xses-cpanel-install.zip  ← upload this to public_html: the app, the
 *   bundled node_modules, .htaccess and the Persian install guide. No docs, no
 *   tests, no tools, and never a config/secret.json.
 * dist/xses-full.zip            ← the whole repository for the development team.
 *
 * Output is deterministic (fixed timestamps, sorted walks) so re-running the
 * build on an unchanged tree produces the identical bytes.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ZipWriter } = require('./_zip');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');
const DIST = path.join(ROOT, 'dist');

const ARGV = process.argv.slice(2);
const flag = (n) => ARGV.indexOf(n) >= 0;
const oi = ARGV.indexOf('--only');
const OPT_ONLY = oi >= 0 ? String(ARGV[oi + 1] || '').trim() : '';
const LIST_ONLY = flag('--list');

const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const VERSION = pkg.version || '0.0.0';
const BUILD_TIME = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));

/* ------------------------------ what to ship ----------------------------- */

// secrets and runtime state must never leave the machine they were created on
const APP_DENY = [
  /^config\/(app|secret)\.json$/,
  /^config\/install\.lock$/,
  /^config\/.*\.bak$/,
  /^data(\/|$)/,
  /(^|\/)node_modules$/,
  /\.log$/,
  /\.tmp$/,
  /(^|\/)\.DS_Store$/,
  /~$/
];

// in node_modules we keep only what the app actually loads at runtime
const NM_DENY = [
  /(^|\/)(test|tests|doc|docs|examples?|\.github|\.nyc_output|coverage)(\/|$)/,
  /\.md$/i,
  /^node_modules\/\.package-lock\.json$/,
  /^node_modules\/\.bin(\/|$)/
];

function makeFilter(denyList) {
  return (name) => !denyList.some((rx) => rx.test(name));
}

function prodDeps() {
  const deps = Object.keys(pkg.dependencies || {});
  const nm = path.join(APP, 'node_modules');
  const missing = deps.filter((d) => !fs.existsSync(path.join(nm, d, 'package.json')));
  return { deps, missing };
}

/** production node_modules only, resolved through the installed lock tree */
function collectNodeModules(zip) {
  const nm = path.join(APP, 'node_modules');
  if (!fs.existsSync(nm)) return 0;
  const keep = makeFilter(NM_DENY);
  let n = 0;
  const walk = (dir, rel) => {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    items.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const it of items) {
      const abs = path.join(dir, it.name);
      const rel2 = rel ? rel + '/' + it.name : it.name;
      if (it.isSymbolicLink()) continue;               // .bin shims: useless on shared hosting
      if (it.isDirectory()) {
        if (rel === '' && it.name.startsWith('.')) continue;
        if (!keep('node_modules/' + rel2)) continue;
        walk(abs, rel2);
      } else if (it.isFile()) {
        if (!keep('node_modules/' + rel2)) continue;
        try { zip.addFile(abs, 'node_modules/' + rel2); n++; } catch (e) { /* unreadable file */ }
      }
    }
  };
  walk(nm, '');
  return n;
}

function fail(msg) {
  console.error('\n✗ build-package: ' + msg + '\n');
  process.exit(2);
}

function buildCpanel() {
  const zip = new ZipWriter({ mtime: BUILD_TIME });
  const keep = makeFilter(APP_DENY);
  zip.addDir(APP, '', (name) => keep(name));
  const appFiles = zip.entries.length;
  const nmFiles = collectNodeModules(zip);

  // the guide lives at the repo docs level but belongs next to index files on a host
  const guides = ['INSTALL-FA.md', 'RUNBOOK-FA.md', 'USER-GUIDE-FA.md'];
  guides.forEach((g) => {
    const p = path.join(ROOT, 'docs', g);
    if (fs.existsSync(p)) zip.addFile(p, g);
    else fail('راهنمای docs/' + g + ' وجود ندارد — بسته ناقص است و نباید ساخته شود.');
  });
  zip.addBuffer('README-deploy-first.txt',
    'XSES ' + VERSION + ' — بسته آماده نصب\n' +
    '===================================\n\n' +
    '۱) این ZIP را در ریشه‌ی اپلیکیشن (مثلاً public_html یا_domains/app) استخراج کنید.\n' +
    '۲) در cPanel → Setup Node.js App: Node version 18 یا 20، Application root = همین پوشه،\n' +
    '   Application startup file = app.js ، Application URL = دامنه‌ی شما. سپس Restart.\n' +
    '۳) پوشه‌های data/logs data/cache data/exports data/uploads باید قابل نوشتن باشند (750).\n' +
    '۴) مرورگر را باز کنید:  https://دامنه/install  — ویزارد همه‌چیز را می‌سازد.\n' +
    '۵) بعد از نصب، config/app.json و config/secret.json را از هر بکاپ عمومی نگه دارید.\n\n' +
    'فایل‌ها: ' + appFiles + ' فایل برنامه + ' + nmFiles + ' فایل node_modules (بدون نیاز به npm install)\n' +
    'راهنمای کامل: INSTALL-FA.md\n');
  return { zip, appFiles, nmFiles };
}

function buildFull() {
  const zip = new ZipWriter({ mtime: BUILD_TIME });
  const add = (abs, name) => { try { zip.addFile(abs, name); return true; } catch (e) { return false; } };

  add(path.join(ROOT, 'README.md'), 'README.md');
  add(path.join(ROOT, '.gitignore'), '.gitignore');
  add(path.join(ROOT, 'AGENTS.md'), 'AGENTS.md');
  const keepApp = makeFilter(APP_DENY);
  zip.addDir(APP, 'app', (name) => keepApp(name));
  collectNodeModulesInto(zip);
  ['docs', 'tools', 'tests'].forEach((d) => {
    const abs = path.join(ROOT, d);
    if (fs.existsSync(abs)) zip.addDir(abs, d, (name) => !/(^|\/)(node_modules|\.cache)(\/|$)/.test(name));
  });
  return { zip };
}

function collectNodeModulesInto(zip) {
  const nm = path.join(APP, 'node_modules');
  if (!fs.existsSync(nm)) return 0;
  const keep = makeFilter(NM_DENY);
  let n = 0;
  const walk = (dir, rel) => {
    let items;
    try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    items.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const it of items) {
      const abs = path.join(dir, it.name);
      const rel2 = rel ? rel + '/' + it.name : it.name;
      if (it.isSymbolicLink()) continue;
      if (it.isDirectory()) { if (!keep('node_modules/' + rel2)) continue; walk(abs, rel2); }
      else if (it.isFile()) { if (!keep('node_modules/' + rel2)) continue; try { zip.addFile(abs, 'app/node_modules/' + rel2); n++; } catch (e) { /* ignore */ } }
    }
  };
  walk(nm, '');
  return n;
}

/* --------------------------------- main ---------------------------------- */

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function main() {
  const wantFull = !OPT_ONLY || OPT_ONLY === 'full';
  const wantCpanel = !OPT_ONLY || OPT_ONLY === 'cpanel';
  const { deps, missing } = prodDeps();
  if (missing.length) {
    console.error('✗ dependency not installed: ' + missing.join(', ') + '\n  run: cd app && npm install --omit=dev   (node_modules must travel inside the ZIP — shared hosts have no npm)');
    process.exit(2);
  }

  fs.mkdirSync(DIST, { recursive: true });
  const manifest = { version: VERSION, built: new Date().toISOString(), buildStamp: BUILD_TIME.toISOString(), packages: {}, dependencies: deps };

  const targets = [];
  if (wantCpanel) targets.push({ key: 'cpanel', file: path.join(DIST, 'xses-cpanel-install.zip'), build: buildCpanel });
  if (wantFull) targets.push({ key: 'full', file: path.join(DIST, 'xses-full.zip'), build: buildFull });

  for (const t of targets) {
    const { zip } = t.build();
    if (LIST_ONLY) {
      console.log('\n[' + path.basename(t.file) + '] ' + zip.entries.length + ' files');
      zip.entries.slice(0, 60).forEach((e) => console.log('  ' + e.name + '  ' + e.buf.length));
      if (zip.entries.length > 60) console.log('  … ' + (zip.entries.length - 60) + ' more');
      continue;
    }
    const res = zip.write(t.file);
    const buf = fs.readFileSync(t.file);
    manifest.packages[t.key] = {
      file: path.basename(res.path),
      bytes: res.bytes,
      files: res.files,
      sha256: sha256(buf),
      megabytes: Math.round((res.bytes / 1048576) * 100) / 100
    };
    console.log('✓ ' + path.basename(res.path) + '  ' + res.files + ' files  ' + (res.bytes / 1048576).toFixed(2) + ' MB  sha256 ' + sha256(buf).slice(0, 16) + '…');
  }

  if (!LIST_ONLY) {
    fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log('✓ manifest.json  (verify with: node tools/verify.js)');
  }
}

main();
