'use strict';

/**
 * میان‌افزار تزریق متغیرهای قالب (EJS locals)
 * و helpers رندر (اعداد فارسی، تاریخ شمسی، CSRF، URL امن)
 */

const config = require('../../config');
const { makeCsrf, sessionFingerprint, safeReturnTo, clientIp } = require('../lib/http');
const { faNum, faInt, faPct, faT, faMinutes, faToman } = require('../lib/format');
const { formatJalali, formatJalaliDateTime, toJalali } = require('../lib/jalali');
const db = require('../db');

function viewLocals(req, res, next) {
  const fp = sessionFingerprint(req);
  res.locals = res.locals || {};
  res.locals.app = {
    name: config.app.name,
    nameEn: config.app.nameEn,
    version: config.app.version,
    baseUrl: config.app.baseUrl,
    logoText: config.app.logoText,
    supportEmail: config.app.supportEmail,
  };
  res.locals.user = req.user || res.locals.user || null;
  res.locals.center = req.user && req.user.role === 'center' ? req.user._center : null;
  res.locals.license = req.license || (req.user && req.user._license) || null;
  res.locals.licenseInactive = !!req.licenseInactive;
  res.locals.licenseBanner = res.locals.licenseBanner || null;
  res.locals.csrfToken = makeCsrf(config.app.appSecret, fp);
  res.locals.currentPath = req.path;
  res.locals.query = req.query || {};
  res.locals.flash = null;
  res.locals.now = new Date();
  res.locals.nowJalali = formatJalali(new Date(), { long: true });
  res.locals.faNum = faNum;
  res.locals.faInt = faInt;
  res.locals.faPct = faPct;
  res.locals.faT = faT;
  res.locals.faMinutes = faMinutes;
  res.locals.faToman = faToman;
  res.locals.jalali = formatJalali;
  res.locals.jalaliDateTime = formatJalaliDateTime;
  res.locals.jalaliParts = toJalali;
  res.locals.safeReturnTo = safeReturnTo;
  res.locals.clientIp = clientIp(req);
  res.locals.isAjax = req.xhr || (req.headers.accept || '').includes('application/json');
  next();
}

/** تنظیم پیام فلش در نشست */
function setFlash(req, type, message) {
  if (!req.session) return;
  req.session.flash = { type, message };
}

function consumeFlash(req, res, next) {
  if (req.session && req.session.flash) {
    res.locals.flash = req.session.flash;
    delete req.session.flash;
  }
  next();
}

module.exports = { viewLocals, setFlash, consumeFlash };
