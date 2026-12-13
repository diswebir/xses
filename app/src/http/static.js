'use strict';
/** Static file server for public/ and data/uploads (no dependencies). */

const fs = require('fs');
const path = require('path');
const config = require('../core/config');
const sec = require('./security');

const MIME = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.pdf': 'application/pdf'
};

const cache = new Map();

function stat(file) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    const key = file;
    const sig = st.size + ':' + st.mtimeMs;
    const hit = cache.get(key);
    if (hit && hit.sig === sig) return hit;
    const buf = fs.readFileSync(file);
    const rec = { sig, buf, etag: 'W/"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"', mtime: st.mtime };
    if (cache.size > 400) cache.clear();
    cache.set(key, rec);
    return rec;
  } catch (e) {
    return null;
  }
}

/**
 * @param relPath request path after the mount prefix
 * @param opts    { root, maxAge, immutable, download }
 */
function serve(ctx, relPath, opts) {
  const o = opts || {};
  const clean = sec.safePath(relPath);
  if (!clean) { ctx.res.writeHead(400).end('bad path'); return true; }
  const root = o.root || config.paths.public;
  const abs = path.resolve(root, clean);
  if (!abs.startsWith(path.resolve(root))) { ctx.res.writeHead(403).end('forbidden'); return true; }
  const rec = stat(abs);
  if (!rec) return false;
  const ext = path.extname(abs).toLowerCase();
  ctx.res.set('Content-Type', MIME[ext] || 'application/octet-stream');
  ctx.res.set('ETag', rec.etag);
  ctx.res.set('Last-Modified', rec.mtime.toUTCString());
  ctx.res.set('Cache-Control', o.immutable ? 'public, max-age=2592000, immutable' : `public, max-age=${o.maxAge === undefined ? 3600 : o.maxAge}`);
  ctx.res.set('X-Content-Type-Options', 'nosniff');
  if (o.download) ctx.res.set('Content-Disposition', `attachment; filename="${o.download}"`);
  if (ext === '.svg' && !o.download) ctx.res.set('Content-Disposition', 'inline');
  if (ctx.method === 'HEAD') { ctx.res.writeHead(200).end(); return true; }
  if (ctx.headers['if-none-match'] === rec.etag) { ctx.res.writeHead(304).end(); return true; }
  ctx.res.writeHead(200).end(rec.buf);
  return true;
}

function clearCache() { cache.clear(); }

module.exports = { serve, MIME, clearCache, stat };
