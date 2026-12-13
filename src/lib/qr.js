'use strict';

/**
 * QR Code — تولید SVG سمت سرور
 * ---------------------------------------------------
 * با استفاده از کتابخانه استاندارد qrcode-generator (MIT، Kazuhiko Arase)
 * که در public/js/qrcode.js قرار دارد و برای مرورگر نیز استفاده می‌شود.
 * خروجی SVG بدون وابستگی به شبکه یا فونت است و در کارت نشانه/چاپ استفاده می‌شود.
 */

const path = require('path');

// کتابخانه UMD: در Node مقدار qrcode را برمی‌گرداند
const qrcode = require(path.join(__dirname, '..', '..', 'public', 'js', 'qrcode.js'));

/**
 * @param {string} text محتوای QR
 * @param {object} opts {ecLevel:'L'|'M'|'Q'|'H', margin, dark, light, cellSize, title}
 * @returns {string} SVG
 */
function makeQrSvg(text, opts = {}) {
  const ec = opts.ecLevel || 'M';
  const margin = opts.margin === undefined ? 4 : opts.margin;
  const qr = qrcode(0, ec);
  qr.addData(String(text), opts.mode || 'Byte');
  qr.make();

  const count = qr.getModuleCount();
  const cell = opts.cellSize || 8;
  const dim = (count + margin * 2) * cell;
  const dark = opts.dark || '#0f172a';
  const light = opts.light || '#ffffff';

  let rects = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        rects += `M${(c + margin) * cell},${(r + margin) * cell}h${cell}v${cell}h${-cell}z`;
      }
    }
  }

  const title = opts.title ? `<title>${escapeXml(opts.title)}</title>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dim}" height="${dim}" viewBox="0 0 ${dim} ${dim}" ` +
    `role="img" aria-label="QR Code" shape-rendering="crispEdges">` +
    title +
    `<rect width="${dim}" height="${dim}" fill="${light}"/>` +
    `<path d="${rects}" fill="${dark}"/>` +
    `</svg>`
  );
}

function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
}

module.exports = { makeQrSvg };
