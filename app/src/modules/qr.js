'use strict';
/**
 * QR generation — SVG (inline, crisp at any print size) + a dependency-free PNG
 * encoder (node:zlib) so the same code works on a bare shared host.
 */

const zlib = require('zlib');
const crypto = require('crypto');
const qrg = require('qrcode-generator');

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function build(text, opts) {
  const o = opts || {};
  const qr = qrg(0, o.level || 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

/** compact, print-friendly SVG with a quiet zone */
function svg(text, opts) {
  const o = opts || {};
  const qr = build(text, o);
  const n = qr.getModuleCount();
  const cell = o.cellSize || 4;
  const margin = o.margin === undefined ? 4 : o.margin;
  const size = (n + margin * 2) * cell;
  const dark = o.dark || '#0f172a';
  const light = o.light || '#ffffff';
  let path = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c++; continue; }
      let run = 1;
      while (c + run < n && qr.isDark(r, c + run)) run++;
      path += `M${(c + margin) * cell} ${(r + margin) * cell}h${run * cell}v${cell}h-${run * cell}z`;
      c += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR">` +
    `<rect width="${size}" height="${size}" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}

/** 8-bit grayscale PNG */
function png(text, opts) {
  const o = opts || {};
  const qr = build(text, o);
  const n = qr.getModuleCount();
  const scale = Math.max(1, o.scale || 6);
  const margin = o.margin === undefined ? 4 : o.margin;
  const size = (n + margin * 2) * scale;
  const rows = Buffer.alloc(size * (size + 1));
  let p = 0;
  for (let y = 0; y < size; y++) {
    rows[p++] = 0; // filter: none
    const mr = Math.floor((y - margin * scale) / scale);
    for (let x = 0; x < size; x++) {
      const mc = Math.floor((x - margin * scale) / scale);
      let on = false;
      if (mr >= 0 && mr < n && mc >= 0 && mc < n) on = qr.isDark(mr, mc);
      rows[p++] = on ? 0 : 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 0;   // grayscale
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function dataUrlPng(text, opts) {
  return 'data:image/png;base64,' + png(text, opts).toString('base64');
}

/** short printable payload for the receptionist screen */
function fingerprintOf(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 8).toUpperCase();
}

module.exports = { svg, png, dataUrlPng, fingerprintOf, build };
