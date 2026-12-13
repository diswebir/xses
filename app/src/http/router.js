'use strict';
/**
 * Minimal HTTP layer: router, request/response wrappers, body parsing.
 * Zero dependencies — deliberately, because cPanel hosts punish heavy stacks.
 */

const { URL } = require('url');
const { E, normalize } = require('../core/errors');

class Router {
  constructor() {
    this.routes = [];
    this.byName = {};
  }
  add(method, pattern, meta, handler) {
    if (typeof meta === 'function') { handler = meta; meta = {}; }
    const keys = [];
    const rx = new RegExp('^' + pattern
      .replace(/\/+$/, '')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/:(\w+)/g, (m, k) => { keys.push(k); return '([^/]+)'; })
      .replace(/\*/g, '(.*)') + '/?$');
    const r = { method, pattern, keys, rx, meta: meta || {}, handler };
    this.routes.push(r);
    if (meta && meta.name) this.byName[meta.name] = r;
    return r;
  }
  get(p, m, h) { return this.add('GET', p, m, h); }
  post(p, m, h) { return this.add('POST', p, m, h); }
  put(p, m, h) { return this.add('PUT', p, m, h); }
  patch(p, m, h) { return this.add('PATCH', p, m, h); }
  delete(p, m, h) { return this.add('DELETE', p, m, h); }
  match(method, pathname) {
    let pathNotFound = false;
    for (let i = 0; i < this.routes.length; i++) {
      const r = this.routes[i];
      const m = r.rx.exec(pathname);
      if (!m) continue;
      if (r.method !== method) { pathNotFound = true; continue; }
      const params = {};
      r.keys.forEach((k, idx) => { params[k] = decodeURIComponent(m[idx + 1]); });
      if (r.keys.length < m.length - 1) params.wildcard = m[r.keys.length + 1];
      return { route: r, params };
    }
    return pathNotFound ? { methodMismatch: true } : null;
  }
  url(name, params) {
    const r = this.byName[name];
    if (!r) return '#';
    let p = r.pattern;
    Object.keys(params || {}).forEach((k) => { p = p.replace(':' + k, encodeURIComponent(params[k])); });
    return p;
  }
}

/* ---------------------------- body parsing -------------------------------- */

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const max = limit || 400000;
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        const err = E.badRequest('حجم ارسالی بیش از حد مجاز است.');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseBody(buf, contentType) {
  const ct = String(contentType || '').toLowerCase();
  const text = buf.toString('utf8');
  if (!text.length) return {};
  if (ct.indexOf('application/json') >= 0) {
    try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : { _: v }; }
    catch (e) { throw E.badRequest('بدنه درخواست JSON معتبر نیست.'); }
  }
  if (ct.indexOf('application/x-www-form-urlencoded') >= 0) {
    const out = {};
    text.split('&').forEach((pair) => {
      if (!pair) return;
      const i = pair.indexOf('=');
      const k = decodeURIComponent((i < 0 ? pair : pair.slice(0, i)).replace(/\+/g, ' '));
      const v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
      if (k.endsWith('[]')) { const kk = k.slice(0, -2); (out[kk] = out[kk] || []).push(v); }
      else if (out[k] !== undefined) out[k] = [].concat(out[k], v);
      else out[k] = v;
    });
    return out;
  }
  if (ct.indexOf('multipart/form-data') >= 0) return parseMultipart(buf, contentType);
  return {};
}

/** small multipart parser — used by CSV import and logo upload */
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!m) return {};
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const out = {};
  let start = buf.indexOf(boundary);
  while (start >= 0) {
    const next = buf.indexOf(boundary, start + boundary.length);
    if (next < 0) break;
    const part = buf.slice(start + boundary.length + 2, next - 2);
    const sep = part.indexOf('\r\n\r\n');
    if (sep > 0) {
      const head = part.slice(0, sep).toString('utf8');
      const body = part.slice(sep + 4);
      const nm = /name="([^"]*)"/i.exec(head);
      const fn = /filename="([^"]*)"/i.exec(head);
      if (nm) {
        if (fn && fn[1]) out[nm[1]] = { filename: fn[1], data: body, size: body.length, type: (/content-type: ([^\r\n]+)/i.exec(head) || [])[1] || 'application/octet-stream' };
        else out[nm[1]] = body.toString('utf8');
      }
    }
    start = next;
  }
  return out;
}

/* ------------------------------ cookies ----------------------------------- */

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

/* --------------------------- response helpers ----------------------------- */

class Res {
  constructor(res) {
    this.res = res;
    this.headers = {};
    this.sent = false;
    this.statusCode = 200;
    this.cookies = [];
  }
  set(name, value) { this.headers[name] = value; return this; }
  cookie(name, value, opts) {
    const o = opts || {};
    let c = `${name}=${encodeURIComponent(value)}`;
    c += `; Path=${o.path || '/'}`;
    if (o.maxAge !== undefined) c += `; Max-Age=${o.maxAge}`;
    if (o.expires) c += `; Expires=${o.expires}`;
    c += `; HttpOnly`;
    c += `; SameSite=${o.sameSite || 'Lax'}`;
    if (o.secure !== false) c += `; Secure`;
    this.cookies.push(c);
    return this;
  }
  clear(name, path) { return this.cookie(name, '', { maxAge: 0, path: path || '/' }); }
  writeHead(code, headers) {
    this.statusCode = code;
    Object.keys(headers || {}).forEach((k) => { this.headers[k] = headers[k]; });
    return this;
  }
  end(body) {
    if (this.sent) return;
    this.sent = true;
    if (this.cookies.length) this.headers['Set-Cookie'] = this.cookies;
    try { this.res.writeHead(this.statusCode, this.headers); } catch (e) { return; }
    if (body === undefined || body === null) this.res.end();
    else if (Buffer.isBuffer(body) || typeof body === 'string') this.res.end(body);
    else this.res.end(JSON.stringify(body));
  }
}

/* ------------------------------- context ---------------------------------- */

function makeContext(req, res, matched, opts) {
  const o = opts || {};
  const proto = o.trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : (req.socket && req.socket.encrypted ? 'https' : 'http');
  const host = (o.trustProxy && req.headers['x-forwarded-host']) || req.headers.host || 'localhost';
  const u = new URL(req.url, `${proto}://${host}`);
  const wrapped = new Res(res);
  const ctx = {
    req, res: wrapped, raw: res,
    method: req.method,
    path: u.pathname,
    query: Object.fromEntries(u.searchParams.entries()),
    url: u,
    params: (matched && matched.params) || {},
    cookies: parseCookies(req.headers.cookie),
    headers: req.headers,
    ip: clientIp(req, o.trustProxy),
    ua: String(req.headers['user-agent'] || '').slice(0, 300),
    origin: `${proto}://${host}`,
    route: matched && matched.route,
    body: {},
    files: {},
    user: null,
    center: null,
    scope: null,
    startedAt: Date.now(),
    id: o.requestId
  };
  return ctx;
}

function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xf = req.headers['x-forwarded-for'];
    if (xf) return String(xf).split(',')[0].trim();
    const real = req.headers['x-real-ip'];
    if (real) return String(real).trim();
  }
  return (req.socket && req.socket.remoteAddress) || '0.0.0.0';
}

module.exports = { Router, Res, makeContext, readBody, parseBody, parseCookies, clientIp, normalize };
