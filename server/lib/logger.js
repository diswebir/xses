'use strict';
const fs = require('fs');
const path = require('path');
const cfg = require('../config');

let stream = null;
function ensure() {
  if (stream) return stream;
  try {
    const d = path.join(cfg.get().dataDir, 'logs');
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
    stream = fs.createWriteStream(path.join(d, 'app.log'), { flags: 'a' });
  } catch (e) { stream = null; }
  return stream;
}
function line(level, msg, meta) {
  const s = JSON.stringify({ t: new Date().toISOString(), level, msg, ...(meta || {}) });
  const f = ensure();
  if (f) f.write(s + '\n'); else process.stderr.write(s + '\n');
}
module.exports = {
  info: (m, x) => line('info', m, x),
  warn: (m, x) => line('warn', m, x),
  error: (m, x) => line('error', m, x),
  debug: (m, x) => { if (cfg.get().env === 'dev') line('debug', m, x); },
};
