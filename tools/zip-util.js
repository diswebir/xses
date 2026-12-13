'use strict';

/**
 * ابزار ساخت ZIP بدون وابستگی خارجی
 * ---------------------------------------------------------
 * از دستور سیستمی `zip` استفاده می‌کند (روی لینوکس/macOS موجود است).
 * اگر نبود، به آرشیو tar.gz سقوط می‌کند تا فرایند ساخت هیچ‌وقت شکست نخورد.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

/** فهرست بازگشتی فایل‌ها به‌صورت مسیر نسبی با `/` */
function listFiles(root, sub = '') {
  const out = [];
  const dir = path.join(root, sub);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = sub ? `${sub}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listFiles(root, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out.sort();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function printHeader(title) {
  console.log(`\n━━━ ${title} ━━━`);
}

function hasZipBinary() {
  try {
    execFileSync('zip', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * ساخت آرشیو
 * @param {string} outFile مسیر فایل خروجی
 * @param {string} rootDir ریشه‌ای که مسیرها نسبت به آن هستند
 * @param {string[]} files فهرست مسیرهای نسبی
 * @param {{name:string,content:string}[]} extra فایل‌های اضافی که باید داخل آرشیو ساخته شوند
 */
async function createZip(outFile, rootDir, files, extra = []) {
  if (fs.existsSync(outFile)) fs.unlinkSync(outFile);

  if (hasZipBinary()) {
    // فایل موقت برای فایل‌های اضافی
    const tmpDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'rszip-'));
    for (const ex of extra) {
      const full = path.join(tmpDir, ex.name);
      ensureDir(path.dirname(full));
      fs.writeFileSync(full, ex.content);
    }
    // لیست فایل‌ها را از طریق stdin به zip بده (سازگار با macOS و لینوکس)
    const list = files.join('\n');
    execFileSync('zip', ['-q', '-@', '-X', outFile], {
      cwd: rootDir,
      input: list,
      maxBuffer: 64 * 1024 * 1024,
    });
    // افزودن فایل‌های اضافی با حفظ مسیر نسبی
    for (const ex of extra) {
      execFileSync('zip', ['-q', '-X', outFile, ex.name], { cwd: tmpDir });
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } else {
    // سقوط به tar.gz
    const tarOut = outFile.replace(/\.zip$/, '.tar.gz');
    execFileSync('tar', ['-czf', tarOut, ...files], { cwd: rootDir, maxBuffer: 64 * 1024 * 1024 });
    outFile = tarOut;
  }

  const st = fs.statSync(outFile);
  return { entries: files.length + extra.length, bytes: st.size, file: outFile };
}

module.exports = { listFiles, ensureDir, fmtSize, printHeader, createZip };
