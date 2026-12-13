/* رازی — کتابخانه مشترک رابط کاربری (بدون framework، بدون build) */
(function (global) {
  'use strict';
  const U = {};
  const FA = '۰۱۲۳۴۵۶۷۸۹';
  U.fa = function (v) { return String(v == null ? '—' : v).replace(/[0-9]/g, (d) => FA[+d]).replace(/[.,]/g, (m) => (m === '.' ? '٫' : '٬')); };
  U.denum = function (s) { return String(s || '').replace(/[۰-۹٠-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d) >= 0 ? '۰۱۲۳۴۵۶۷۸۹'.indexOf(d) : '٠١٢٣٤٥٦٧٨٩'.indexOf(d))); };
  U.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); };
  U.money = function (n) { return U.fa(Number(n || 0).toLocaleString('en-US')) + ' ریال'; };

  // ---------- Jalali ----------
  function div(a, b) { return Math.trunc(a / b); }
  function mod(a, b) { return a - Math.trunc(a / b) * b; }
  const breaks = [-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178];
  function jalCal(jy) {
    const bl = breaks.length; let gy = jy + 621, leapJ = -14, jp = breaks[0], jm, jump = null, i;
    for (i = 1; i < bl; i += 1) { jm = breaks[i]; jump = jm - jp; if (jy < jm) break; leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4); jp = jm; }
    let n = jy - jp;
    leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
    if (jump !== null && mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
    const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
    const march = 20 + leapJ - leapG;
    if (jump !== null && jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
    let leap = mod(mod(n + 1, 33) - 1, 4); if (leap === -1) leap = 4;
    return { leap, gy, march };
  }
  function g2d(gy, gm, gd) {
    let d = div((gy + div(gm - 8, 6) + 100100) * 1461, 4) + div(153 * mod(gm + 9, 12) + 2, 5) + gd - 34840408;
    return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  }
  function d2g(jdn) {
    let j = 4 * jdn + 139361631;
    j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
    const i = div(mod(j, 1461), 4) * 5 + 308;
    const gd = div(mod(i, 153), 5) + 1, gm = mod(div(i, 153), 12) + 1;
    return { gy: div(j, 1461) - 100100 + div(8 - gm, 6), gm, gd };
  }
  function d2j(jdn) {
    const gy = d2g(jdn).gy; let jy = gy - 621;
    const r = jalCal(jy); const jdn1f = g2d(gy, 3, r.march); let jm, jd, k = jdn - jdn1f;
    if (k >= 0) { if (k <= 185) { jm = 1 + div(k, 31); jd = mod(k, 31) + 1; return { jy, jm, jd }; } k -= 186; }
    else { jy -= 1; k += 179; if (r.leap === 1) k += 1; }
    jm = 7 + div(k, 30); jd = mod(k, 30) + 1; return { jy, jm, jd };
  }
  U.jalali = function (dateStr) {
    if (!dateStr) return '—';
    const p = String(dateStr).slice(0, 10).split('-').map(Number);
    if (p.length < 3 || !p[0]) return String(dateStr);
    const j = d2j(g2d(p[0], p[1], p[2]));
    return U.fa(j.jy + '/' + (j.jm < 10 ? '0' : '') + j.jm + '/' + (j.jd < 10 ? '0' : '') + j.jd);
  };
  U.jalaliNow = function () { const d = new Date(); return U.jalali(d.toISOString().slice(0, 10)); };
  U.fromJalali = function (s) {
    const n = U.denum(s).replace(/\D/g, ' ').trim().split(/\s+/).map(Number);
    if (n.length < 3) return null;
    const jdn = (function () {
      // j2d
      const r = jalCal(n[0]); const gy = r.gy;
      return g2d(gy, 3, r.march) + (n[1] - 1) * 31 - div(n[1], 7) * (n[1] - 7) + n[2] - 1;
    })();
    const g = d2g(jdn);
    return g.gy + '-' + (g.gm < 10 ? '0' : '') + g.gm + '-' + (g.gd < 10 ? '0' : '') + g.gd;
  };
  U.validNid = function (code) {
    const s = U.denum(code).replace(/\D/g, '');
    if (!/^\d{8,10}$/.test(s)) return false;
    const id = s.padStart(10, '0');
    if (/^(\d)\1{9}$/.test(id)) return false;
    let sum = 0; for (let i = 0; i < 9; i++) sum += Number(id[i]) * (10 - i);
    const r = sum % 11, c = Number(id[9]);
    return r < 2 ? c === r : c === 11 - r;
  };

  // ---------- HTTP ----------
  let CSRF = '';
  U.setCsrf = function (v) { CSRF = v || ''; };
  U.api = async function (path, opts) {
    opts = opts || {};
    const headers = Object.assign({ Accept: 'application/json' }, opts.headers || {});
    if (opts.body && !(opts.body instanceof FormData)) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.body); }
    if (opts.method && opts.method !== 'GET' && CSRF) headers['X-CSRF-Token'] = CSRF;
    let r;
    try { r = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body, credentials: 'same-origin' }); }
    catch (e) { throw new Error('اتصال اینترنت شما قطع است.'); }
    const sc = (r.headers.get('Set-Cookie') || ''); void sc;
    if (r.status === 401 && !opts.silent) { U.on401 && U.on401(); }
    const ct = r.headers.get('content-type') || '';
    let data;
    if (ct.indexOf('json') >= 0) data = await r.json();
    else data = { ok: r.ok, text: await r.text() };
    if (!r.ok || data.ok === false) {
      const e = new Error((data && data.error) || ('خطای ' + r.status));
      e.status = r.status; e.code = data && data.code; e.field = data && data.field;
      throw e;
    }
    if (data.csrf) CSRF = data.csrf;
    return data;
  };

  // ---------- اعلان و مودال ----------
  U.toast = function (msg, kind, ms) {
    let box = document.querySelector('.toasts');
    if (!box) { box = document.createElement('div'); box.className = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ' ' + kind : '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; t.style.transition = '.3s'; setTimeout(() => t.remove(), 320); }, ms || 3600);
    return t;
  };
  U.bad = function (e) { U.toast((e && e.message) || 'خطای نامشخص', 'bad', 5200); };
  U.modal = function (html, opts) {
    opts = opts || {};
    const mask = document.createElement('div'); mask.className = 'mask';
    const d = document.createElement('div'); d.className = 'dlg';
    d.innerHTML = html; mask.appendChild(d); document.body.appendChild(mask);
    mask.addEventListener('click', (ev) => { if (ev.target === mask && !opts.sticky) close(); });
    function close() { mask.remove(); }
    if (opts.onMount) opts.onMount(d, close);
    return { el: d, close };
  };
  U.confirm = function (title, text, danger) {
    return new Promise((resolve) => {
      const m = U.modal('<h3>' + U.esc(title) + '</h3><p>' + U.esc(text) + '</p><div class="acts">' +
        '<button class="btn ' + (danger ? 'danger' : '') + '" data-y>بله، انجام بده</button><button class="btn ghost" data-n>انصراف</button></div>', { sticky: true });
      m.el.querySelector('[data-y]').onclick = () => { m.close(); resolve(true); };
      m.el.querySelector('[data-n]').onclick = () => { m.close(); resolve(false); };
    });
  };
  U.prompt = function (title, fields) {
    return new Promise((resolve) => {
      const html = '<h3>' + U.esc(title) + '</h3><div class="f">' + fields.map((f, i) =>
        '<div><label>' + U.esc(f.label) + '</label>' +
        (f.type === 'select'
          ? '<select data-i="' + i + '">' + f.options.map((o) => '<option value="' + U.esc(o.v) + '">' + U.esc(o.t) + '</option>').join('') + '</select>'
          : '<input data-i="' + i + '" type="' + (f.type || 'text') + '" value="' + U.esc(f.value || '') + '" placeholder="' + U.esc(f.ph || '') + '">') +
        (f.hint ? '<div class="hint">' + U.esc(f.hint) + '</div>' : '') + '</div>').join('') +
        '</div><div class="acts"><button class="btn" data-y>تأیید</button><button class="btn ghost" data-n>انصراف</button></div>';
      const m = U.modal(html, { sticky: true });
      m.el.querySelector('[data-y]').onclick = () => {
        const out = {};
        fields.forEach((f, i) => { const el = m.el.querySelector('[data-i="' + i + '"]'); out[f.key] = el.type === 'checkbox' ? el.checked : el.value; });
        m.close(); resolve(out);
      };
      m.el.querySelector('[data-n]').onclick = () => { m.close(); resolve(null); };
      const first = m.el.querySelector('input,select'); if (first) first.focus();
    });
  };

  // ---------- عناصر کمک‌بصری ----------
  U.BAND = { VL: { c: '#7c3aed', t: 'خیلی پایین' }, L: { c: '#2563eb', t: 'پایین' }, AV: { c: '#0d9488', t: 'متوسط' }, H: { c: '#d97706', t: 'بالا' }, VH: { c: '#dc2626', t: 'خیلی بالا' } };
  U.DOM = { N: 'روان‌رنجوری', E: 'برون‌گرایی', O: 'گشودگی', A: 'توافق‌پذیری', C: 'وظیفه‌شناسی' };
  U.STATUS = { queued: ['info', 'در انتظار اسکن'], awaiting_enroll: ['info', 'در انتظار ثبت‌نام'], in_progress: ['warn', 'در حال آزمون'], submitted: ['ok', 'ثبت‌شده'], expired: ['bad', 'منقضی'], voided: ['bad', 'باطل'] };
  U.statusTag = function (s) { const x = U.STATUS[s] || ['muted', s]; return '<span class="tag ' + x[0] + '">' + x[1] + '</span>'; };
  /**
   * جدول: هم حالت آرگومان‌های پشت‌سرهم و هم حالت [[col],…] + rows پشتیبانی می‌شود.
   * U.table(['key','عنوان',kind,render], … , rows, 'متن خالی')
   * kind = 'num' برای وسط‌چین بودن.
   */
  U.table = function () {
    const a = Array.prototype.slice.call(arguments);
    let empty = null, rows = [], cols = [];
    if (a.length && typeof a[a.length - 1] === 'string') empty = a.pop();
    if (a.length && Array.isArray(a[a.length - 1]) && (!a[a.length - 1].length || (a[a.length - 1][0] && !Array.isArray(a[a.length - 1][0])))) rows = a.pop();
    if (a.length === 1 && Array.isArray(a[0]) && a[0].length && Array.isArray(a[0][0])) cols = a[0];
    else cols = a;
    if (!rows || !rows.length) return '<div class="empty">' + (empty || 'موردی یافت نشد.') + '</div>';
    return '<div class="tw"><table class="t"><thead><tr>' + cols.map((c) => '<th>' + c[1] + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map((r) => '<tr>' + cols.map((c) => '<td' + (c[2] === 'num' ? ' class="num"' : '') + '>' + (c[3] ? c[3](r) : U.esc(r[c[0]] == null ? '—' : r[c[0]])) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
  };
  /** رادار کوچک برای پنل‌ها */
  U.radar = function (table) {
    const cx = 150, cy = 128, R = 88;
    const keys = ['N', 'E', 'O', 'A', 'C'];
    const get = (d) => { const x = (table || []).find((t) => (t.code || t.d) === d); return x ? Number(x.T) : 50; };
    const pts = keys.map((k, i) => {
      const a = (-90 + i * 72) * Math.PI / 180;
      const r = R * Math.min(1, Math.max(0.06, (get(k) - 20) / 60));
      return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), a, k, T: get(k) };
    });
    const rings = [0.33, 0.66, 1].map((f) => '<polygon points="' + keys.map((_, i) => { const a = (-90 + i * 72) * Math.PI / 180; return (cx + R * f * Math.cos(a)).toFixed(1) + ',' + (cy + R * f * Math.sin(a)).toFixed(1); }).join(' ') + '" fill="none" stroke="#e2e8f0"/>').join('');
    const labels = pts.map((p) => {
      const lx = cx + (R + 22) * Math.cos(p.a), ly = cy + (R + 18) * Math.sin(p.a);
      return '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" font-size="10" fill="#475569" text-anchor="middle">' + U.DOM[p.k] + '<tspan x="' + lx.toFixed(1) + '" dy="12" font-weight="700" fill="#1d4ed8">' + U.fa(Math.round(p.T)) + '</tspan></text>';
    }).join('');
    return '<svg viewBox="0 0 300 270" style="width:100%;max-width:330px">' + rings +
      pts.map((p) => '<line x1="' + cx + '" y1="' + cy + '" x2="' + (cx + R * Math.cos(p.a)).toFixed(1) + '" y2="' + (cy + R * Math.sin(p.a)).toFixed(1) + '" stroke="#eef2f7"/>').join('') +
      '<polygon points="' + pts.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ') + '" fill="rgba(29,78,216,.15)" stroke="#1d4ed8" stroke-width="2"/>' +
      pts.map((p) => '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="3" fill="#1d4ed8"/>').join('') + labels + '</svg>';
  };
  U.domBar = function (d) {
    const c = U.BAND[d.band] || U.BAND.AV;
    return '<div class="row"><span style="min-width:96px">' + U.DOM[d.d || d.code] + '</span>' +
      '<span class="bar grow"><i style="width:' + Math.min(100, Math.max(2, d.T)) + '%;background:' + c.c + '"></i><s style="left:50%"></s></span>' +
      '<b style="min-width:38px;text-align:center;color:' + c.c + '">' + U.fa(Math.round(d.T)) + '</b>' +
      '<span class="tag" style="color:' + c.c + '">' + c.t + '</span></div>';
  };
  U.dl = function (filename, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime || 'application/json;charset=utf-8' }));
    a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  U.store = { get: (k) => { try { return JSON.parse(localStorage.getItem('razi:' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('razi:' + k, JSON.stringify(v)); } catch (e) { } } };
  U.clock = function (sec) { const m = Math.floor(sec / 60), s = sec % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; };

  global.UI = U;
})(window);
