'use strict';
/** server/routes/public.js — مسیرهای عمومی (استعلام اصالت گزارش، اطلاعات سامانه) */
const express = require('express');
const cfg = require('../config');
const db = require('../db');
const U = require('../lib/util');
const V = require('../lib/validate');
const { rate } = require('../lib/ratelimit');

const r = express.Router();

r.get('/info', (req, res) => {
  const c = cfg.get();
  res.json({ ok: true, app: c.appName, installed: !!c.installed, version: c.version || '1.0.0', domains: U.fa ? ['N', 'E', 'O', 'A', 'C'] : [] });
});

/** استعلام اصالت گزارش: فقط «آیا این کد واقعی است» — بدون افشای محتوا */
r.get('/verify', rate(30, 60000, (req) => 'vf:' + req.ip), async (req, res, next) => {
  try {
    const code = V.str(req.query.code, { label: 'کد گزارش', required: true, max: 20 }).toUpperCase();
    const rep = await db.reports.findOne({ where: { code }, scopeBypass: true });
    if (!rep) return res.json({ ok: true, valid: false, message: 'این کد در سامانه ثبت نشده است.' });
    const s = await db.sessions.findOne({ where: { id: rep.session_id }, scopeBypass: true });
    const center = await db.centers.findOne({ where: { id: rep.center_id }, select: ['id', 'name', 'code', 'city'] });
    const test = s ? await db.tests.findOne({ where: { id: s.test_id }, select: ['id', 'title'] }) : null;
    const expect = U.hmacShort(cfg.get().secret, 'report:' + rep.session_id + ':' + JSON.stringify(s && s.scores) + ':' + rep.code, 24);
    res.json({
      ok: true, valid: expect === rep.sig, code: rep.code,
      center: center ? center.name : null, city: center ? center.city : null,
      test: test ? test.title : null, issued_at: rep.created_at, issued_jalali: U.toJalali(String(rep.created_at).slice(0, 10)),
      status: s ? s.status : null,
      message: expect === rep.sig ? 'این گزارش در سامانه رازی معتبر و دست‌نخورده است.' : 'امضای گزارش با محتوا هم‌خوان نیست؛ ممکن است ویرایش شده باشد.',
    });
  } catch (e) { next(e); }
});

/** مشاهده گزارش توسط مراجع — فقط اگر مرکز اجازه داده باشد و امضا درست باشد */
r.get('/report/:code', rate(60, 60000, (req) => 'rp:' + req.ip), async (req, res, next) => {
  try {
    const code = V.str(req.params.code, { label: 'کد گزارش', required: true, max: 20 }).toUpperCase();
    const rep = await db.reports.findOne({ where: { code }, scopeBypass: true });
    const page = (title, body, tone) => res.status(tone === 'bad' ? 404 : 200).send(
      '<!doctype html><html dir="rtl" lang="fa"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + title + '</title><link rel="stylesheet" href="/assets/report.css"></head><body style="background:#f1f5f9">' +
      '<div style="max-width:640px;margin:8vh auto;padding:26px;background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(2,6,23,.08)">' +
      '<h1 style="font-size:1.15rem;margin:0 0 8px">' + title + '</h1>' + body + '</div></body></html>');
    if (!rep) return page('گزارش یافت نشد', '<p>کد وارد شده در سامانه رازی ثبت نشده است. در خواندن کد دقت کنید یا با مرکز صادرکننده تماس بگیرید.</p><p><a href="/">بازگشت</a></p>', 'bad');
    const s = await db.sessions.findOne({ where: { id: rep.session_id }, scopeBypass: true });
    const center = await db.centers.findOne({ where: { id: rep.center_id }, select: ['id', 'name', 'settings'] });
    const expect = U.hmacShort(cfg.get().secret, 'report:' + rep.session_id + ':' + JSON.stringify(s && s.scores) + ':' + rep.code, 24);
    if (expect !== rep.sig) return page('امضای گزارش نامعتبر است', '<p>محتوای این گزارش با نسخه ثبت‌شده در سامانه هم‌خوان نیست. پرینت خود را به مرکز نشان دهید.</p>', 'bad');
    if (!(center && center.settings && center.settings.show_report_to_client)) {
      return page('گزارش در دسترس مراجع نیست', '<p>مرکز <b>' + U.esc(center ? center.name : '') + '</b> تحویل مستقیم گزارش به مراجع را فعال نکرده است. اصالت کد تأیید شد؛ برای دریافت نسخه کامل با مرکز تماس بگیرید.</p>' +
        '<p class="mini">کد: ' + U.esc(rep.code) + ' · صادره: ' + U.fa(U.toJalali(String(rep.created_at).slice(0, 10))) + '</p>');
    }
    const report = require('../services/report');
    res.send(report.renderHtml(rep.payload, { cssHref: '/assets/report.css' }));
  } catch (e) { next(e); }
});

module.exports = r;
