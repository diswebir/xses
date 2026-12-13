'use strict';

/**
 * ساخت آرشیو کامل سورس (برای توسعه‌دهنده/آرشیو کارفرما)
 * ---------------------------------------------------------
 * شامل: کد، views، public، tests، docs، agent.md، README، schema
 * بدون: node_modules، storage/config.json، lock، لاگ‌ها، releases
 *
 * اجرا: npm run zip:source
 * خروجی: releases/ravansanj-source-<version>.zip
 */

const fs = require('fs');
const path = require('path');
const { createZip, ensureDir, listFiles, fmtSize, printHeader } = require('./zip-util');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const OUT = path.join(ROOT, 'releases', `ravansanj-source-${pkg.version}.zip`);

const EXCLUDE_DIRS = new Set([
  'node_modules', '.git', 'releases', 'storage', 'coverage', '.nyc_output', '.cache', '.vscode', '.idea',
]);
const EXCLUDE_FILES = new Set(['.DS_Store', 'Thumbs.db', 'npm-debug.log', '.env']);
const EXCLUDE_EXT = new Set(['.log', '.zip', '.tmp', '.swp']);

function shouldSkip(rel) {
  const parts = rel.split('/');
  if (parts.some((p) => EXCLUDE_DIRS.has(p))) return true;
  const base = parts[parts.length - 1];
  if (EXCLUDE_FILES.has(base)) return true;
  if (EXCLUDE_EXT.has(path.extname(base))) return true;
  return false;
}

async function main() {
  printHeader('ساخت بسته سورس کامل');
  ensureDir(path.dirname(OUT));

  const files = listFiles(ROOT).filter((rel) => !shouldSkip(rel));
  if (!files.length) throw new Error('هیچ فایلی برای آرشیو پیدا نشد.');

  // افزودن .gitkeep برای پوشه‌های storage
  const extra = [
    { name: 'storage/.gitkeep', content: '' },
    { name: 'storage/logs/.gitkeep', content: '' },
    { name: 'storage/uploads/.gitkeep', content: '' },
  ];

  const stat = await createZip(OUT, ROOT, files, extra);
  console.log(`\n✅ ${path.relative(ROOT, OUT)}`);
  console.log(`   ${stat.entries} فایل · ${fmtSize(stat.bytes)}`);
  console.log('\nمحتویات کلیدی:');
  for (const key of ['agent.md', 'docs/blueprint.md', 'docs/install-guide.md', 'docs/api.md', 'README.md']) {
    console.log(`   ${files.includes(key) ? '✓' : '✗'} ${key}`);
  }
}

main().catch((e) => {
  console.error('❌ ساخت بسته سورس ناموفق بود:', e.message);
  process.exit(1);
});
