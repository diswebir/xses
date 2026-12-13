'use strict';
/**
 * A dependency-free ZIP writer (deflate + stored), because the build machine is
 * this same sandbox and cPanel hosts rarely ship `zip`.
 *
 * Only what we need is implemented: UTF-8 names, deflated or stored entries,
 * deterministic output (fixed timestamp) so two builds of the same tree produce
 * byte-identical archives.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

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

function dosTime(d) {
  const dt = d instanceof Date ? d : new Date();
  const year = Math.max(1980, dt.getUTCFullYear());
  const dosDate = ((year - 1980) << 9) | ((dt.getUTCMonth() + 1) << 5) | dt.getUTCDate();
  const dosTime = (dt.getUTCHours() << 11) | (dt.getUTCMinutes() << 5) | Math.floor(dt.getUTCSeconds() / 2);
  return { time: dosTime & 0xffff, date: dosDate & 0xffff };
}

/** unix mode -> ms-dos external attributes (keeps +x for scripts and 0644/0755) */
function extAttr(name, isDir, mode) {
  const unix = isDir ? 0o40755 : (mode || 0o100644);
  return ((((unix & 0xffff) << 16) | (isDir ? 0x10 : 0x00)) >>> 0);
}

class ZipWriter {
  constructor(opts) {
    const o = opts || {};
    this.entries = [];
    this.mtime = o.mtime || new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
    this.level = o.level === undefined ? 9 : o.level;
  }

  addBuffer(name, data, opts) {
    const o = opts || {};
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    this.entries.push({ name: name.replace(/\\/g, '/'), buf, mode: o.mode, comment: o.comment });
    return this;
  }

  addFile(absPath, name, opts) {
    const st = fs.statSync(absPath);
    if (!st.isFile()) return this;
    return this.addBuffer(name, fs.readFileSync(absPath), Object.assign({ mode: st.mode }, opts || {}));
  }

  /** recursively add a directory; filter(nameRelativeToRoot) decides inclusion */
  addDir(absRoot, prefix, filter) {
    const walk = (dir, rel) => {
      const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const it of items) {
        const abs = path.join(dir, it.name);
        const rel2 = rel ? rel + '/' + it.name : it.name;
        const name = (prefix ? prefix + '/' : '') + rel2;
        if (it.isDirectory()) {
          if (filter && !filter(name, true)) continue;
          walk(abs, rel2);
        } else if (it.isFile()) {
          if (filter && !filter(name, false)) continue;
          this.addFile(abs, name);
        }
      }
    };
    walk(absRoot, '');
    return this;
  }

  build() {
    const { time, date } = dosTime(this.mtime);
    const local = [];
    const central = [];
    let offset = 0;

    for (const e of this.entries) {
      const nameBuf = Buffer.from(e.name, 'utf8');
      const crc = crc32(e.buf);
      const deflated = zlib.deflateRawSync(e.buf, { level: this.level });
      const useDeflate = deflated.length + 12 < e.buf.length;
      const body = useDeflate ? deflated : e.buf;
      const method = useDeflate ? 8 : 0;

      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      lh.writeUInt16LE(0x0800, 6);          // UTF-8 filename flag
      lh.writeUInt16LE(method, 8);
      lh.writeUInt16LE(time, 10);
      lh.writeUInt16LE(date, 12);
      lh.writeUInt32LE(crc, 14);
      lh.writeUInt32LE(body.length, 18);
      lh.writeUInt32LE(e.buf.length, 22);
      lh.writeUInt16LE(nameBuf.length, 26);
      lh.writeUInt16LE(0, 28);
      local.push(lh, nameBuf, body);

      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4);
      ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(0x0800, 8);
      ch.writeUInt16LE(method, 10);
      ch.writeUInt16LE(time, 12);
      ch.writeUInt16LE(date, 14);
      ch.writeUInt32LE(crc, 16);
      ch.writeUInt32LE(body.length, 20);
      ch.writeUInt32LE(e.buf.length, 24);
      ch.writeUInt16LE(nameBuf.length, 28);
      ch.writeUInt32LE(0, 30);               // extra len
      ch.writeUInt16LE(0, 32);               // comment len
      ch.writeUInt16LE(0, 34);               // disk
      ch.writeUInt16LE(0, 36);               // internal attrs
      ch.writeUInt32LE(extAttr(e.name, false, e.mode), 38);
      ch.writeUInt32LE(offset, 42);
      central.push(ch, nameBuf);

      offset += lh.length + nameBuf.length + body.length;
    }

    const centralBuf = Buffer.concat(central);
    const centralOffset = offset;
    const eo = Buffer.alloc(22);
    eo.writeUInt32LE(0x06054b50, 0);
    eo.writeUInt16LE(0, 4);
    eo.writeUInt16LE(0, 6);
    eo.writeUInt16LE(this.entries.length, 8);
    eo.writeUInt16LE(this.entries.length, 10);
    eo.writeUInt32LE(centralBuf.length, 12);
    eo.writeUInt32LE(centralOffset, 16);
    eo.writeUInt16LE(0, 20);
    return Buffer.concat([...local, centralBuf, eo]);
  }

  write(outPath) {
    const buf = this.build();
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);
    return { path: outPath, bytes: buf.length, files: this.entries.length };
  }
}

module.exports = { ZipWriter, crc32 };

/**
 * Minimal ZIP reader — only what verify.js needs: the central directory, plus
 * per-entry CRC/size checks and an inflate for the content hash.
 */
function readZip(buf) {
  const EOCD_SIG = 0x06054b50;
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 66000; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('central directory entry ' + n + ' is corrupt');
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const extAttr = buf.readUInt32LE(p + 38);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    entries.push({ name, method, crc, compSize, size, extAttr, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { entries, count, cdSize, cdOffset };
}

/** returns a Buffer of the entry's bytes, verifying its CRC32 */
function extract(buf, entry) {
  const local = entry.local;
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error('bad local header for ' + entry.name);
  const nameLen = buf.readUInt16LE(local + 26);
  const extraLen = buf.readUInt16LE(local + 28);
  const start = local + 30 + nameLen + extraLen;
  const raw = buf.slice(start, start + entry.compSize);
  let data;
  if (entry.method === 8) data = zlib.inflateRawSync(raw);
  else if (entry.method === 0) data = raw;
  else throw new Error('unsupported compression method ' + entry.method + ' for ' + entry.name);
  const crc = crc32(data);
  if (crc !== entry.crc) throw new Error('CRC mismatch for ' + entry.name + ' (stored ' + entry.crc + ', computed ' + crc + ')');
  if (data.length !== entry.size) throw new Error('size mismatch for ' + entry.name);
  return data;
}

module.exports = { ZipWriter, crc32, readZip, extract };
