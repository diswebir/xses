'use strict';
// Builds two archives in ./release:
//  1) full source (code, docs, blueprint, agent.md, tests, content, scripts)
//  2) cPanel install package (runtime only, production node_modules, installer)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT = path.join(ROOT, 'release');
const STAGE = path.join(OUT, '.stage');
const ver = pkg.version;

const SKIP = new Set(['.git', 'release', 'storage', 'node_modules', '.env', 'install.lock']);

function copyTree(src, dst, filter = () => true) {
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const rel = path.relative(ROOT, s);
    if (SKIP.has(name) || name.startsWith('.env') && name !== '.env.example') continue;
    if (!filter(rel, s)) continue;
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      copyTree(s, d, filter);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function zipDir(dir, outFile) {
  if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
  execFileSync('zip', ['-qr', outFile, '.'], { cwd: dir, stdio: 'inherit' });
  return outFile;
}

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }

rmrf(STAGE);
fs.mkdirSync(OUT, { recursive: true });

// 1) Full source package
const full = path.join(STAGE, 'full');
fs.mkdirSync(full, { recursive: true });
copyTree(ROOT, full, (rel) => !rel.startsWith('node_modules'));
const fullZip = zipDir(full, path.join(OUT, `xses-full-source-v${ver}.zip`));

// 2) cPanel install package (runtime only)
const inst = path.join(STAGE, 'install');
fs.mkdirSync(inst, { recursive: true });
const RUNTIME = ['app.js', 'package.json', 'src', 'public', 'migrations', 'content', '.env.example', 'README.md', 'docs/INSTALL_FA.md', 'docs/BLUEPRINT.md'];
for (const item of RUNTIME) {
  const s = path.join(ROOT, item);
  const d = path.join(inst, item);
  fs.mkdirSync(path.dirname(d), { recursive: true });
  if (fs.statSync(s).isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyTree(s, d); } else fs.copyFileSync(s, d);
}
// Remove test-only content from runtime package
for (const junk of ['content/neo/source_ipip_neo_300_en.json']) rmrf(path.join(inst, junk));
fs.mkdirSync(path.join(inst, 'storage'), { recursive: true });
fs.writeFileSync(path.join(inst, 'storage', 'README.txt'), 'این پوشه توسط ویزارد نصب ساخته می‌شود.\n');

// Production dependencies only (pure-JS, no native build needed).
fs.copyFileSync(path.join(ROOT, 'package-lock.json'), path.join(inst, 'package-lock.json'));
execFileSync('npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], { cwd: inst, stdio: 'inherit' });
const instZip = zipDir(inst, path.join(OUT, `xses-cpanel-install-v${ver}.zip`));

rmrf(STAGE);
console.log('built:', fullZip, instZip);
