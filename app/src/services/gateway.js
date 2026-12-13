'use strict';
/**
 * Notification gateways (SMS / e-mail). Deliberately provider-agnostic and
 * dependency-free: shared hosting rarely lets you install an SDK, so this uses
 * plain HTTPS calls with the Node core http/https modules.
 *
 * Nothing here is required for the platform to work. With no credentials the
 * message simply stays in the in-app inbox (jobs.notifications handles that).
 */

const https = require('https');
const http = require('http');
const config = require('../core/config');
const logger = require('../core/logger');

function post(url, body, headers) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = lib.request({
      method: 'POST',
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + (u.search || ''),
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, headers || {}),
      timeout: 12000
    }, (res) => {
      let out = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { out += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: out.slice(0, 500) }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('gateway timeout')); });
    req.end(data);
  });
}

/**
 * kavenegar-compatible SMS. Requires config.sms.apiKey + config.sms.sender.
 */
async function sendSms(to, text) {
  if (!config.sms.apiKey) return { ok: false, error: 'sms api key missing' };
  const u = new URL('https://api.kavenegar.com/v1/' + encodeURIComponent(config.sms.apiKey) + '/sms/send.json');
  const res = await post(u.href, { receptor: to, message: text, sender: config.sms.sender || undefined });
  const ok = res.status >= 200 && res.status < 300;
  return { ok, ref: ok ? String(res.body).slice(0, 60) : null, error: ok ? null : 'http ' + res.status };
}

async function sendMail(to, subject, text) {
  if (!config.mail.host) return { ok: false, error: 'smtp host missing' };
  // No SMTP client is bundled: use the host's mail() through a local relay if
  // configured, otherwise report failure so the queue does not silently drop.
  if (!config.mail.relayUrl) return { ok: false, error: 'no mail relay configured (set mail.relayUrl)' };
  const res = await post(config.mail.relayUrl, { to, subject, text, from: config.mail.from });
  return { ok: res.status >= 200 && res.status < 300, ref: null, error: res.status >= 300 ? 'http ' + res.status : null };
}

async function send(notification) {
  const n = notification;
  if (n.channel === 'sms') {
    if (!config.sms.enabled) return { ok: false, error: 'sms disabled' };
    const out = await sendSms(n.to, stripLinks(n.body));
    logger.info('sms', { to: n.to ? n.to.slice(-4) : '', ok: out.ok });
    return out;
  }
  if (n.channel === 'email') {
    if (!config.mail.enabled) return { ok: false, error: 'mail disabled' };
    return sendMail(n.to, n.subject, n.body);
  }
  return { ok: true, ref: 'inbox' };
}

/** SMS bodies must not carry long URLs (they are billed and truncated). */
function stripLinks(t) {
  return String(t || '').replace(/https?:\/\/\S+/g, (m) => (m.length > 30 ? m.slice(0, 28) + '…' : m)).slice(0, 460);
}

module.exports = { send, sendSms, sendMail, stripLinks };
