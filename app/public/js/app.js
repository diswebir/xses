/* eslint-disable */
/**
 * XSES staff console behaviour. Progressive enhancement only: every page works
 * without this file (forms are plain POSTs, tables are server-rendered).
 */
(function () {
  'use strict';

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function csrf() { var m = $('meta[name="csrf-token"]'); return m ? m.getAttribute('content') : ''; }

  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }

  /* ------------------------------- drawer/nav ------------------------------ */
  function drawer() {
    var body = document.body;
    $$('[data-drawer]').forEach(function (b) {
      on(b, 'click', function () { body.classList.toggle('nav-open'); });
    });
    on(body, 'click', function (e) {
      if (body.classList.contains('nav-open') && !e.target.closest('.side') && !e.target.closest('[data-drawer]')) body.classList.remove('nav-open');
    });
  }

  /* --------------------------------- clock --------------------------------- */
  function clocks() {
    var els = $$('[data-clock]');
    if (!els.length) return;
    function tick() {
      var d = new Date();
      var t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      els.forEach(function (e) { e.textContent = t; });
    }
    tick();
    setInterval(tick, 20000);
  }

  /* --------------------------------- modals -------------------------------- */
  function modals() {
    $$('[data-close]').forEach(function (b) { on(b, 'click', function () { close(b); }); });
    $$('.modal').forEach(function (m) {
      on(m, 'click', function (e) { if (e.target === m) m.hidden = true; });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') $$('.modal:not([hidden])').forEach(function (m) { m.hidden = true; });
    });
  }
  function close(btn) { var m = btn.closest('.modal'); if (m) m.hidden = true; }
  function open(id) { var m = document.getElementById(id); if (m) m.hidden = false; return m; }

  /* --------------------------- copy-to-clipboard --------------------------- */
  function copyables() {
    $$('[data-copy]').forEach(function (b) {
      on(b, 'click', function () {
        var v = b.getAttribute('data-copy');
        var done = function () { swap(b, 'کپی شد ✓'); };
        if (navigator.clipboard) navigator.clipboard.writeText(v).then(done, function () { legacy(v); done(); });
        else { legacy(v); done(); }
      });
    });
  }
  function legacy(v) {
    var ta = document.createElement('textarea');
    ta.value = v; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { }
    document.body.removeChild(ta);
  }
  function swap(b, txt) { var old = b.textContent; b.textContent = txt; setTimeout(function () { b.textContent = old; }, 1400); }

  /* --------------------------- password strength --------------------------- */
  function pwMeter() {
    var input = $('[data-pwcheck]');
    var meter = $('[data-pwmeter]');
    if (!input || !meter) return;
    var bar = meter.querySelector('i') || meter;
    on(input, 'input', function () {
      var v = input.value, score = 0;
      if (v.length >= 8) score++;
      if (v.length >= 12) score++;
      if (/[A-Z]/.test(v) && /[a-z]/.test(v)) score++;
      if (/\d/.test(v)) score++;
      if (/[^\w\s]/.test(v)) score++;
      var pct = Math.min(100, (score / 5) * 100);
      bar.style.width = pct + '%';
      bar.className = score <= 2 ? 'weak' : score === 3 ? 'fair' : 'strong';
      meter.setAttribute('title', score <= 2 ? 'ضعیف' : score === 3 ? 'متوسط' : 'قوی');
    });
  }

  /* ------------------------------ jalali masks ----------------------------- */
  function masks() {
    $$('[data-jdate]').forEach(function (i) {
      on(i, 'input', function () {
        var v = i.value.replace(/[^\d۰-۹]/g, '').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
        var out = v.slice(0, 8);
        if (out.length > 4) out = out.slice(0, 4) + '/' + out.slice(4);
        if (out.length > 7) out = out.slice(0, 7) + '/' + out.slice(7, 9);
        i.value = out;
      });
    });
    $$('input[inputmode="numeric"]:not([data-jdate])').forEach(function (i) {
      if (i.getAttribute('pattern')) return;
      on(i, 'input', function () { i.value = i.value.replace(/[^\d۰-۹\s+]/g, ''); });
    });
  }

  /* ------------------------------- table sort ------------------------------ */
  function sorting() {
    $$('th[data-sort]').forEach(function (th) {
      on(th, 'click', function () {
        var table = th.closest('table');
        var idx = $$('.tb thead th', table).indexOf(th);
        var rows = $$('tbody tr', table);
        var asc = !th.classList.contains('asc');
        $$('.tb th', table).forEach(function (h) { h.classList.remove('asc', 'desc'); });
        th.classList.add(asc ? 'asc' : 'desc');
        rows.sort(function (a, b) {
          var x = (a.children[idx] || {}).textContent || '';
          var y = (b.children[idx] || {}).textContent || '';
          var nx = parseFloat(x.replace(/[^\d.-]/g, '')), ny = parseFloat(y.replace(/[^\d.-]/g, ''));
          if (!isNaN(nx) && !isNaN(ny)) return asc ? nx - ny : ny - nx;
          return asc ? x.localeCompare(y, 'fa') : y.localeCompare(x, 'fa');
        }).forEach(function (r) { r.parentElement.appendChild(r); });
      });
    });
  }

  /* --------------------------- live session monitor ------------------------ */
  function liveMonitor() {
    var table = $('#live-table');
    if (!table) return;
    var timer = null, paused = false;
    function paint(row) {
      var tr = table.querySelector('[data-session="' + row.id + '"]');
      if (!tr) return;
      var idle = Math.round((Date.now() - new Date(String(row.last_activity_at).replace(' ', 'T') + 'Z').getTime()) / 1000);
      var cells = tr.children;
      if (cells[3]) cells[3].textContent = fa(row.ev || 0);
      if (cells[4]) {
        cells[4].innerHTML = '<span class="live-dot ' + (idle > 120 ? 'amber' : 'ok') + '"></span>' + fa(idle) + ' ثانیه';
      }
      if (cells[5]) cells[5].textContent = fa(Math.round((row.duration_ms || 0) / 60000)) + ' دقیقه';
    }
    function tick() {
      if (paused || document.hidden) return;
      fetch('/api/v1/monitor', { headers: { 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.sessions) j.sessions.forEach(paint); })
        .catch(function () { });
    }
    timer = setInterval(tick, 5000);
    on($('[data-refresh-now]'), 'click', tick);
    on(document, 'visibilitychange', function () { if (!document.hidden) tick(); });
  }
  function fa(n) { return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }

  /* ----------------------------- staff reset pw ---------------------------- */
  function staffReset() {
    var modal = $('#m-reset');
    if (!modal) return;
    $$('[data-reset]').forEach(function (b) {
      on(b, 'click', function () {
        var id = b.getAttribute('data-reset');
        var name = b.getAttribute('data-name');
        var form = modal.querySelector('form');
        if (form) form.action = '/center/staff/' + id + '/password';
        var h = modal.querySelector('.modal-h h3');
        if (h) h.textContent = 'بازنشانی رمز — ' + name;
        var t = modal.querySelector('input[name="password"]');
        if (t) t.value = '';
        modal.hidden = false;
        var foot = modal.querySelector('.modal-f button');
        if (foot) { foot.setAttribute('form', form ? form.id : ''); foot.textContent = 'ثبت'; }
      });
    });
  }

  /* -------------------------- assignment quick form ------------------------ */
  function assignForm() {
    var f = $('[data-assignform]');
    if (!f) return;
    var client = f.querySelector('[name="client_id"]');
    var quick = f.querySelector('[name="quick_name"]');
    if (!client || !quick) return;
    function sync() {
      var has = !!quick.value.trim();
      client.required = !has;
      quick.style.borderColor = has ? 'var(--brand)' : '';
    }
    on(client, 'change', function () { if (client.value) quick.value = ''; sync(); });
    on(quick, 'input', sync);
    on(f, 'submit', sync);
  }

  /* ------------------------------- consent UX ------------------------------ */
  function consentScroll() {
    var box = $('[data-consent-scroll]');
    var form = $('[data-consent]');
    if (!box || !form) return;
    var hidden = form.querySelector('[name="scrolled"]');
    function mark() {
      if (box.scrollTop + box.clientHeight >= box.scrollHeight - 12) {
        box.classList.add('read');
        if (hidden) hidden.value = '1';
      }
    }
    on(box, 'scroll', mark);
    setTimeout(function () { if (box.scrollHeight <= box.clientHeight) mark(); }, 200);
  }

  /* -------------------------------- fetch api ------------------------------ */
  function api(path, payload) {
    return fetch(path, {
      method: payload ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'X-Requested-With': 'XMLHttpRequest' },
      credentials: 'same-origin',
      body: payload ? JSON.stringify(payload) : undefined
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, data: j }; }); });
  }

  /* -------------------------------- keyboard ------------------------------- */
  function shortcuts() {
    on(document, 'keydown', function (e) {
      if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === '/') { var s = $('.searchf input'); if (s) { e.preventDefault(); s.focus(); } }
      if (e.altKey && e.key === 'n') { var a = $('a[href="/center/assignments/new"]'); if (a) location.href = a.href; }
    });
  }

  /* -------------------------------- banner --------------------------------- */
  function flashAutohide() {
    $$('.flash').forEach(function (f) {
      setTimeout(function () { f.classList.add('fade'); }, 7000);
      on(f, 'click', function (e) { if (e.target.tagName === 'A') return; f.remove(); });
    });
  }

  function init() {
    drawer(); clocks(); modals(); copyables(); pwMeter(); masks(); sorting();
    liveMonitor(); staffReset(); assignForm(); consentScroll(); shortcuts(); flashAutohide();
    document.documentElement.classList.add('js');
  }
  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', init);
  else init();

  window.XSES = { api: api, open: open, close: close, csrf: csrf };
})();
