'use strict';
/** JSON-lines logger with size-based rotation. No external dependency. */

const fs = require('fs');
const path = require('path');
const config = require('./config');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const current = LEVELS[process.env.LOG_LEVEL] || (config.app.env === 'development' ? LEVELS.debug : LEVELS.info);
const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 4;

let stream = null;
let bytes = 0;

function ensureLog() {
  if (stream) return stream;
  try {
    if (!fs.existsSync(config.paths.logs)) fs.mkdirSync(config.paths.logs, { recursive: true });
    const f = path.join(config.paths.logs, 'app.log');
    if (fs.existsSync(f)) bytes = fs.statSync(f).size;
    stream = fs.createWriteStream(f, { flags: 'a' });
    stream.on('error', () => { stream = null; });
  } catch (e) { stream = null; }
  return stream;
}

function rotateIfNeeded() {
  if (bytes < MAX_BYTES) return;
  try {
    if (stream) stream.end();
    stream = null;
    const f = path.join(config.paths.logs, 'app.log');
    for (let i = KEEP - 1; i >= 1; i--) {
      const from = `${f}.${i}`, to = `${f}.${i + 1}`;
      if (fs.existsSync(from)) fs.renameSync(from, to);
    }
    if (fs.existsSync(f)) fs.renameSync(f, f + '.1');
    bytes = 0;
  } catch (e) { /* logging must never crash the request */ }
}

function redact(meta) {
  if (!meta || typeof meta !== 'object') return meta;
  const out = {};
  Object.keys(meta).forEach((k) => {
    if (/pass|secret|token|key|cookie|authorization|otp|national|phone/i.test(k)) {
      out[k] = '‹redacted›';
    } else if (meta[k] && typeof meta[k] === 'object') {
      out[k] = Array.isArray(meta[k]) ? meta[k].slice(0, 20) : redact(meta[k]);
    } else {
      out[k] = meta[k];
    }
  });
  return out;
}

function emit(level, msg, meta) {
  if (LEVELS[level] < current) return;
  const line = JSON.stringify({ t: new Date().toISOString(), l: level, m: msg, d: redact(meta || null) }).replace(/"d":null,?/, '');
  const toConsole = config.app.env === 'development' || level === 'error';
  if (toConsole) {
    // Passenger captures stdout into the error log; keep it short there.
    process.stdout.write(`${level.toUpperCase()} ${msg} ${meta && meta.code ? meta.code : ''}\n`);
  }
  const s = ensureLog();
  if (s) {
    rotateIfNeeded();
    s.write(line + '\n');
    bytes += line.length + 1;
  }
}

module.exports = {
  debug: (m, d) => emit('debug', m, d),
  info: (m, d) => emit('info', m, d),
  warn: (m, d) => emit('warn', m, d),
  error: (m, d) => emit('error', m, d),
  child: (base) => ({
    debug: (m, d) => emit('debug', m, Object.assign({}, base, d)),
    info: (m, d) => emit('info', m, Object.assign({}, base, d)),
    warn: (m, d) => emit('warn', m, Object.assign({}, base, d)),
    error: (m, d) => emit('error', m, Object.assign({}, base, d))
  }),
  tail: (n) => {
    try {
      const f = path.join(config.paths.logs, 'app.log');
      const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
      return lines.slice(-(n || 100));
    } catch (e) { return []; }
  },
  LEVELS
};
