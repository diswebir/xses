'use strict';
/**
 * HTML shell + shared UI primitives. Everything is server-rendered: no build
 * step, no framework, works offline, prints properly.
 */

const ids = require('../core/ids');
const config = require('../core/config');
const sec = require('../http/security');

const e = ids.escapeHtml;

const ICONS = {
  dash: '<path d="M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>',
  qr: '<path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h-2zM19 19h2v2h-2zM15 19h2v2h-2zM19 15h2v2h-2z"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6 1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
  pulse: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  warn: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
  print: '<path d="M6 9V2h12v7"/><rect x="6" y="14" width="12" height="8"/><path d="M6 18H2v-7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v7h-4"/>',
  chart: '<path d="M18 20V10M12 20V4M6 20v-6"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  arrow: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2l1 3-2 1 .5 2.5L16 10l-1-2-3.3 4.3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
  lock: '<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 14 0v1"/>',
  tag: '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.4"/>',
  bell: '<path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  spark: '<path d="M13 2L3 14h8l-1 8 10-12h-8z"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>'
};

function icon(name, size) {
  return `<svg class="ic" width="${size || 18}" height="${size || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.dash}</svg>`;
}

const NAV = {
  platform: [
    { g: 'مدیریت پلتفرم' },
    { t: 'داشبورد', h: '/platform', i: 'dash' },
    { t: 'مراکز', h: '/platform/centers', i: 'users' },
    { t: 'بسته‌ها و دسترسی‌ها', h: '/platform/plans', i: 'card' },
    { g: 'آزمون‌ها' },
    { t: 'کاتالوگ آزمون', h: '/platform/tests', i: 'book' },
    { t: 'بانک سوال نئو', h: '/platform/tests/NEO-PIR/items', i: 'list' },
    { t: 'آمار آیتم‌ها', h: '/platform/tests/NEO-PIR/stats', i: 'chart' },
    { g: 'سیستم' },
    { t: 'مالی و فاکتورها', h: '/platform/billing', i: 'card' },
    { t: 'کاربران پلتفرم', h: '/platform/users', i: 'users' },
    { t: 'لاگ فعالیت', h: '/platform/audit', i: 'pulse' },
    { t: 'پشتیبان‌گیری', h: '/platform/backup', i: 'db' },
    { t: 'تنظیمات', h: '/platform/settings', i: 'gear' }
  ],
  center_owner: [
    { g: 'مرکز' },
    { t: 'داشبورد', h: '/center', i: 'dash' },
    { t: 'مراجعان', h: '/center/clients', i: 'users' },
    { t: 'انتساب آزمون', h: '/center/assignments', i: 'qr' },
    { t: 'اتاق مانیتورینگ', h: '/center/monitor', i: 'pulse', badge: 'live' },
    { g: 'نتایج' },
    { t: 'گزارش‌ها', h: '/center/reports', i: 'file' },
    { t: 'صف بررسی', h: '/center/review', i: 'check' },
    { t: 'آمار و تحلیل', h: '/center/analytics', i: 'chart' },
    { g: 'حساب' },
    { t: 'پرسنل', h: '/center/staff', i: 'users' },
    { t: 'بسته و صورتحساب', h: '/center/billing', i: 'card' },
    { t: 'تنظیمات مرکز', h: '/center/settings', i: 'gear' }
  ],
  psychologist: [
    { t: 'داشبورد', h: '/center', i: 'dash' },
    { t: 'صف بررسی', h: '/center/review', i: 'check', badge: 'queue' },
    { t: 'گزارش‌ها', h: '/center/reports', i: 'file' },
    { t: 'اتاق مانیتورینگ', h: '/center/monitor', i: 'pulse' },
    { t: 'مراجعان', h: '/center/clients', i: 'users' },
    { t: 'انتساب‌ها', h: '/center/assignments', i: 'qr' },
    { t: 'تنظیمات', h: '/center/settings', i: 'gear' }
  ],
  receptionist: [
    { t: 'داشبورد', h: '/center', i: 'dash' },
    { t: 'مراجعان', h: '/center/clients', i: 'users' },
    { t: 'ثبت و صدور QR', h: '/center/assignments/new', i: 'plus' },
    { t: 'انتساب‌ها', h: '/center/assignments', i: 'qr' },
    { t: 'وضعیت نتایج', h: '/center/reports', i: 'file', limited: true }
  ]
};

function navFor(user) {
  if (!user) return [];
  if (user.role === 'platform_owner' || user.role === 'platform_staff') return NAV.platform;
  return NAV[user.role] || NAV.center_owner;
}

/**
 * page(ctx, opts) → full HTML document
 * opts: title, heading, sub, actions[], content, flash, wide, back, breadcrumbs
 */
function page(ctx, opts) {
  const o = opts || {};
  const user = ctx.user;
  const nav = o.nav === false ? [] : navFor(user);
  const csrf = sec.csrfToken(ctx);
  const flash = o.flash || ctx.flash || null;
  const titleText = (o.heading ? o.heading + ' · ' : '') + (o.title || config.app.title);
  let navHtml = '';
  nav.forEach((n) => {
    if (n.g) { navHtml += `<div class="nav-g">${e(n.g)}</div>`; return; }
    const active = ctx.path === n.h || (n.h !== '/center' && n.h !== '/platform' && ctx.path.indexOf(n.h) === 0);
    navHtml += `<a class="nav-i ${active ? 'on' : ''}" href="${n.h}">${icon(n.i)}<span>${e(n.t)}</span>${n.limited ? '<em class="tag-s">محدود</em>' : ''}</a>`;
  });

  const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="csrf-token" content="${e(csrf)}">
<meta name="referrer" content="same-origin">
<title>${e(titleText)}</title>
<link rel="stylesheet" href="/assets/css/app.css?v=1.0.0">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<script src="/assets/js/app.js?v=1.0.0" defer></script>
${o.head || ''}
</head>
<body class="${o.bodyClass || ''} ${user ? '' : 'bare'}">
<a class="skip" href="#main">پرش به محتوا</a>
${o.chromeless ? '' : chrome(ctx, navHtml, user, o)}
<main id="main" class="${o.wide ? 'wide' : ''} ${o.chromeless ? 'chromeless' : ''}">
  ${o.immersive ? '' : `<header class="ph">
    ${o.back ? `<a class="back" href="${e(o.back)}">→ بازگشت</a>` : ''}
    <div class="ph-t">
      <h1>${e(o.heading || o.title || '')}</h1>
      ${o.sub ? `<p>${o.sub}</p>` : ''}
    </div>
    <div class="ph-a">${(o.actions || []).join('')}</div>
  </header>`}
  ${flash ? flashHtml(flash) : ''}
  ${o.breadcrumbs ? crumbs(o.breadcrumbs) : ''}
  ${o.content || ''}
</main>
${o.chromeless ? '' : `<footer class="pf">
  <span>${e(config.app.name)} نسخه ۱.۰ · ${new Date().getFullYear()}</span>
  <span class="dot"></span><span>پایگاه داده MySQL</span>
  ${config.app.support.phone ? `<span class="dot"></span><span>پشتیبانی: ${e(config.app.support.phone)}</span>` : ''}
</footer>`}
${o.scripts ? o.scripts.join('\n') : ''}
</body></html>`;
  return html;
}

/**
 * faShell — the respondent-facing chrome: no sidebar, no admin furniture,
 * a step rail and a countdown slot. Used for every /p/ page.
 * opts: title, step, steps[], content, token, center, wide, scripts, head,
 *       progress, note, danger
 */
function faShell(ctx, o) {
  o = o || {};
  const csrf = sec.csrfToken(ctx);
  const steps = o.steps || [];
  const idx = o.step ? steps.indexOf(o.step) : -1;
  let rail = '';
  if (steps.length) {
    rail = '<ol class="fsteps">' + steps.map((t, i) => {
      const cls = i < idx ? 'done' : i === idx ? 'now' : '';
      return `<li class="${cls}"><span>${ids.toFaDigits(i + 1)}</span><em>${e(t)}</em>${i < idx ? icon('check', 13) : ''}</li>`;
    }).join('') + '</ol>';
  }
  const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1">
<meta name="csrf-token" content="${e(csrf)}">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex,nofollow,noarchive,noimageindex">
<title>${e((o.title ? o.title + ' · ' : '') + (o.center && o.center.name ? o.center.name : config.app.title))}</title>
<link rel="stylesheet" href="/assets/css/app.css?v=1.0.0">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
${o.head || ''}
</head>
<body class="fa ${o.bodyClass || ''}">
<div class="fa-top">
  <div class="fa-brand">
    <span class="logo">X</span>
    <div><b>${e(o.center && o.center.name ? o.center.name : config.app.title)}</b>${o.center && o.center.city ? `<small>${e(o.center.city)}</small>` : ''}</div>
  </div>
  ${o.right || ''}
</div>
${o.progress ? `<div class="fa-bar"><i style="width:${ids.clamp(Number(o.progress) || 0, 0, 100)}%"></i></div>` : ''}
<main class="fa-main ${o.wide ? 'wide' : ''}">
  ${rail}
  ${o.note ? `<div class="fa-note ${o.danger ? 'danger' : ''}">${o.note}</div>` : ''}
  ${o.content || ''}
</main>
<footer class="fa-foot">
  <span>نتیجه این پرسش‌نامه برچسب بیماری نیست و فقط برای گفت‌وگوی تخصصی است.</span>
  <span class="dot"></span><span>${e(config.app.name)}</span>
</footer>
${o.scripts ? o.scripts.join('\n') : ''}
</body></html>`;
  return html;
}

function chrome(ctx, navHtml, user, o) {
  if (!user) return '';
  const roleFa = { platform_owner: 'مدیر پلتفرم', platform_staff: 'کارشناس پلتفرم', center_owner: 'مدیر مرکز', psychologist: 'روان‌شناس', receptionist: 'منشی' }[user.role] || user.role;
  const impersonating = ctx.session && ctx.session.impersonated_by;
  return `<aside class="side">
  <div class="brand">
    <span class="logo">X</span>
    <div><b>${e(config.app.name)}</b><small>${e(user.center_name || 'پلتفرم مدیریت')}</small></div>
  </div>
  <nav class="nav">${navHtml}</nav>
  <div class="side-f">
    <div class="who">${e(user.name || user.username || 'کاربر')}<small>${e(roleFa)}</small></div>
    <a class="out" href="/auth/logout">${icon('logout', 16)} خروج</a>
  </div>
</aside>
<header class="top">
  <button class="burger" data-drawer aria-label="منو">☰</button>
  <div class="top-crumb">${(o.breadcrumbs || [o.heading || '']).map((c) => e(typeof c === 'string' ? c : c.t)).join(' / ')}</div>
  <div class="top-r">
    ${user.center_id ? `<a class="chip" href="/center/assignments/new">${icon('plus', 15)} آزمون جدید</a>` : ''}
    <span class="chip quiet">${icon('clock', 14)} <span data-clock></span></span>
  </div>
</header>
${impersonating ? `<div class="imp">⚠ شما در حالت «ورود به‌جای مرکز» هستید — فقط خواندن. <a href="/platform/impersonate/stop">خروج</a></div>` : ''}`;
}

function flashHtml(f) {
  const t = f.type || 'info';
  return `<div class="flash ${t}">${t === 'ok' ? icon('check', 16) : t === 'err' ? icon('warn', 16) : icon('eye', 16)}<div>${e(f.text)}</div>${f.link ? `<a href="${e(f.link)}">${e(f.linkText || 'مشاهده')}</a>` : ''}</div>`;
}
function crumbs(list) {
  return `<div class="crumbs">${list.map((c, i) => {
    const last = i === list.length - 1;
    return last ? `<span>${e(typeof c === 'string' ? c : c.t)}</span>` : `<a href="${e(typeof c === 'string' ? '#' : c.h)}">${e(typeof c === 'string' ? c : c.t)}</a>`;
  }).join('<i>‹</i>')}</div>`;
}

/* ------------------------------- primitives ------------------------------- */

function card(title, body, opts) {
  const o = opts || {};
  return `<section class="card ${o.cls || ''}">
  ${title || o.actions ? `<div class="card-h"><h3>${e(title || '')}</h3><div>${(o.actions || []).join('')}</div></div>` : ''}
  <div class="card-b">${body}</div>
  ${o.foot ? `<div class="card-f">${o.foot}</div>` : ''}
</section>`;
}

function statTile(s) {
  return `<div class="tile ${s.tone || ''}">
  <div class="tile-l">${e(s.label)}</div>
  <div class="tile-v">${e(String(s.value))}${s.unit ? `<small>${e(s.unit)}</small>` : ''}</div>
  ${s.delta ? `<div class="tile-d ${s.delta.startsWith('+') ? 'up' : 'dn'}">${e(s.delta)}</div>` : ''}
  ${s.hint ? `<div class="tile-h">${e(s.hint)}</div>` : ''}
</div>`;
}

function table(cols, rows, opts) {
  const o = opts || {};
  if (!rows || !rows.length) return empty(o.emptyText || 'موردی برای نمایش نیست.', o.emptyAction);
  const head = cols.map((c) => `<th${c.align ? ` class="ta-${c.align}"` : ''}${c.sort ? ` data-sort="${c.key}"` : ''}>${e(c.t)}</th>`).join('');
  const body = rows.map((r) => `<tr${o.rowAttrs ? ` ${o.rowAttrs(r)}` : ''}>${cols.map((c) => `<td${c.align ? ` class="ta-${c.align}"` : ''}>${c.render ? c.render(r) : e(r[c.key] === undefined || r[c.key] === null ? '—' : String(r[c.key]))}</td>`).join('')}</tr>`).join('');
  return `<div class="tw ${o.dense ? 'dense' : ''} ${o.scroll ? 'scroll' : ''}"><table class="tb"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${o.pager || ''}`;
}

function empty(text, action) {
  return `<div class="empty"><div class="empty-i">◇</div><p>${e(text)}</p>${action ? `<div>${action}</div>` : ''}</div>`;
}

function badge(text, tone) {
  return `<span class="bdg ${tone || 'gray'}">${e(text)}</span>`;
}

const STATUS_FA = {
  pending: ['در انتظار', 'gray'], started: ['در حال انجام', 'live'], completed: ['تکمیل شده', 'ok'],
  published: ['منتشر شده', 'ok'], draft: ['پیش‌نویس', 'amber'], needs_review: ['بررسی نشده', 'amber'],
  active: ['فعال', 'ok'], suspended: ['تعلیق', 'red'], expired: ['منقضی', 'red'], trial: ['آزمایشی', 'blue'],
  abandoned: ['رهاشده', 'red'], cancelled: ['لغوشده', 'gray'], flagged: ['پرچم‌دار', 'red'],
  void: ['باطل', 'gray'], unpaid: ['پرداخت‌نشده', 'amber'], paid: ['پرداخت‌شده', 'ok'],
  VALID: ['معتبر', 'ok'], VALID_WITH_CAVEAT: ['معتبر با نکته', 'amber'], QUESTIONABLE: ['نیازمند بازبینی', 'amber'], INVALID: ['نامعتبر', 'red'],
  ok: ['قابل اتکا', 'ok'], warn: ['با احتیاط', 'amber'], fail: ['نامطلوب', 'red'], na: ['—', 'gray']
};
function statusBadge(code) {
  const s = STATUS_FA[code] || [code, 'gray'];
  return badge(s[0], s[1]);
}

function bandBadge(band, label) {
  return `<span class="bdg band-${band}">${e(label || band)}</span>`;
}

function button(label, href, opts) {
  const o = opts || {};
  const cls = `btn ${o.kind || 'ghost'} ${o.small ? 'sm' : ''} ${o.block ? 'block' : ''}`;
  const extra = Object.keys(o).filter((k) => ['attrs', 'onclick', 'method', 'icon'].includes(k)).map((k) => {
    if (k === 'onclick') return `onclick="${e(o.onclick)}"`;
    if (k === 'icon') return '';
    return o[k];
  }).join(' ');
  const ic = o.icon ? icon(o.icon, 15) + ' ' : '';
  if (o.method) {
    return `<form method="post" action="${e(href)}" class="inline" ${extra}>${hiddenCsrf(o.csrf)}<button class="${cls}" type="submit">${ic}${e(label)}</button></form>`;
  }
  return `<a class="${cls}" href="${e(href)}" ${extra}>${ic}${e(label)}</a>`;
}

function hiddenCsrf(token) {
  return token ? `<input type="hidden" name="_csrf" value="${e(token)}">` : '';
}

function field(f) {
  const id = f.name;
  const label = `<label for="${e(id)}">${e(f.label)}${f.required ? '<b class="req">*</b>' : ''}</label>`;
  let input;
  const val = f.value === undefined || f.value === null ? '' : f.value;
  const at = ` name="${e(id)}" id="${e(id)}" ${f.required ? 'required' : ''} ${f.disabled ? 'disabled' : ''} ${f.attrs || ''}`;
  switch (f.type) {
    case 'select':
      input = `<select${at}>${(f.options || []).map((op) => `<option value="${e(op.v)}"${String(op.v) === String(val) ? ' selected' : ''}>${e(op.t)}</option>`).join('')}</select>`;
      break;
    case 'textarea':
      input = `<textarea${at} rows="${f.rows || 3}" placeholder="${e(f.placeholder || '')}">${e(val)}</textarea>`;
      break;
    case 'checkbox':
      return `<label class="chk"><input type="checkbox" name="${e(id)}" value="1"${val ? ' checked' : ''} ${f.attrs || ''}><span>${e(f.label)}${f.hint ? `<small>${e(f.hint)}</small>` : ''}</span></label>`;
    case 'radio':
      return `<div class="radios">${(f.options || []).map((op) => `<label><input type="radio" name="${e(id)}" value="${e(op.v)}"${String(op.v) === String(val) ? ' checked' : ''}> ${e(op.t)}</label>`).join('')}</div>`;
    case 'hidden':
      return `<input type="hidden" name="${e(id)}" value="${e(val)}">`;
    case 'static':
      return `<div class="fld"><label>${e(f.label)}</label><div class="stat-v">${e(val)}</div></div>`;
    case 'password': case 'email': case 'number': case 'date': case 'tel': case 'url': case 'search':
      input = `<input type="${f.type}"${at} value="${e(val)}" placeholder="${e(f.placeholder || '')}" ${f.type === 'number' ? `min="${f.min !== undefined ? f.min : ''}" max="${f.max !== undefined ? f.max : ''}"` : ''}>`;
      break;
    default:
      input = `<input type="text"${at} value="${e(val)}" placeholder="${e(f.placeholder || '')}">`;
  }
  return `<div class="fld ${f.wide ? 'wide' : ''} ${f.error ? 'err' : ''}">${label}${input}${f.error ? `<span class="fe">${e(f.error)}</span>` : f.hint ? `<small class="hint">${e(f.hint)}</small>` : ''}</div>`;
}

function form(action, fields, opts) {
  const o = opts || {};
  const grid = fields.map((f) => field(f)).join('');
  return `<form method="${o.method || 'post'}" action="${e(action)}" class="form ${o.cls || ''}" ${o.enctype ? `enctype="${o.enctype}"` : ''} ${o.attrs || ''}>
  ${hiddenCsrf(o.csrf)}${grid}
  ${o.buttons !== false ? `<div class="form-a">${o.submit || '<button class="btn primary" type="submit">ذخیره</button>'}${o.cancel ? `<a class="btn ghost" href="${e(o.cancel)}">انصراف</a>` : ''}</div>` : ''}
  </form>`;
}

function grid(cols, items) {
  return `<div class="grid g${cols}">${items.join('')}</div>`;
}

function progress(pct, tone, label) {
  const p = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return `<div class="pg" title="${p}%"><i class="${tone || ''}" style="width:${p}%"></i><span>${label || ids.toFaDigits(p) + '٪'}</span></div>`;
}

function modal(id, title, body, opts) {
  const o = opts || {};
  return `<div class="modal" id="${e(id)}" hidden><div class="modal-b ${o.wide ? 'wide' : ''}">
  <div class="modal-h"><h3>${e(title)}</h3><button class="x" data-close>×</button></div>
  <div class="modal-c">${body}</div>
  ${o.foot ? `<div class="modal-f">${o.foot}</div>` : ''}
  </div></div>`;
}

function kv(list) {
  return `<dl class="kv">${list.filter(Boolean).map((x) => `<div><dt>${e(x[0])}</dt><dd>${x[1]}</dd></div>`).join('')}</dl>`;
}

function tabs(items, active) {
  return `<div class="tabs">${items.map((it) => `<a class="${it.h === active ? 'on' : ''}" href="${e(it.h)}">${e(it.t)}</a>`).join('')}</div>`;
}

function alertBox(tone, title, text, actions) {
  return `<div class="alert ${tone}"><div class="alert-t">${e(title)}</div><div class="alert-x">${text}</div>${actions ? `<div class="alert-a">${actions.join(' ')}</div>` : ''}</div>`;
}

module.exports = { page, faShell, icon, card, statTile, table, badge, statusBadge, bandBadge, button, field, form, grid, progress, modal, kv, tabs, alertBox, navFor, STATUS_FA, empty, hiddenCsrf };
