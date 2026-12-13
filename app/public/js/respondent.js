/* eslint-disable */
/**
 * XSES respondent runtime — the hardened test page.
 *
 * Threat model: a motivated respondent on their own phone/desktop who wants an
 * artificially good/bad profile, or wants help from someone else.
 * What this script does (policy lives on the server, this is enforcement):
 *   - one item at a time, answers locked after submit, no back navigation
 *   - fullscreen required, every exit is measured and reported
 *   - copy / paste / cut / context menu / print / devtools blocked + reported
 *   - per-item render time enforced (buttons stay disabled for minRenderMs)
 *   - response time, focus losses, absence length, clock skew recorded
 *   - answers buffered in localStorage so a network drop never loses data
 *   - a second tab on the same session is detected and reported
 * Plain ES5/ES2017 only: no build step, must survive an old Android WebView.
 */
(function () {
  'use strict';

  var CFG = window.__XCFG || {};
  var API = CFG.api || '/p/api';
  var SCALE = CFG.scale || [
    { v: 0, label: 'کاملاً خلاف' }, { v: 1, label: 'خلاف' }, { v: 2, label: 'نیمه‌درست' },
    { v: 3, label: 'درست' }, { v: 4, label: 'کاملاً درست' }
  ];

  var els = {};
  var state = {
    code: null, seq: 0, item: null, shownAt: 0, busy: false, finished: false,
    focusLost: 0, hiddenSince: 0, fsExits: 0, lastError: null, started: 0,
    serverSkew: 0, sameKeyStreak: 0, lastKey: '', queued: 0, total: 0, n: 0
  };
  var qkey = 'xses_q:' + (CFG.sessionCode || 'anon');
  var lockKey = 'xses_lock:' + (CFG.sessionCode || 'anon');

  /* ------------------------------- utilities ------------------------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function on(el, ev, fn, opt) { if (el) el.addEventListener(ev, fn, opt || false); }
  function fa(n) { return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function csrf() { var m = $('meta[name="csrf-token"]'); return m ? m.getAttribute('content') : ''; }

  function store() {
    try { return window.localStorage; } catch (e) { return memoryFallback; }
  }
  var memStore = {};
  var memoryFallback = {
    getItem: function (k) { return memStore[k] === undefined ? null : memStore[k]; },
    setItem: function (k, v) { memStore[k] = String(v); },
    removeItem: function (k) { delete memStore[k]; }
  };

  function pending() {
    try { return JSON.parse(store().getItem(qkey) || '[]'); } catch (e) { return []; }
  }
  function pushPending(row) {
    var list = pending();
    list.push(row);
    try { store().setItem(qkey, JSON.stringify(list.slice(-400))); } catch (e) { /* quota */ }
  }
  function clearPending(list) {
    try { store().setItem(qkey, JSON.stringify(list || [])); } catch (e) { }
  }

  /* -------------------------------- transport ------------------------------ */

  function call(path, payload, opts) {
    var o = opts || {};
    var body = payload === undefined ? null : JSON.stringify(payload);
    var p = fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), 'X-Requested-With': 'XMLHttpRequest' },
      body: body,
      credentials: 'same-origin',
      cache: 'no-store'
    });
    if (o.timeout) {
      p = new Promise(function (resolve, reject) {
        var t = setTimeout(function () { reject(new Error('timeout')); }, o.timeout);
        p.then(function (r) { clearTimeout(t); resolve(r); }, function (r) { clearTimeout(t); reject(r); });
      });
    }
    return p.then(function (r) {
      var st = r.headers.get('date');
      if (st) state.serverSkew = Date.now() - new Date(st).getTime();
      if (!r.ok && r.status >= 400) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          var err = new Error((j.error && j.error.message) || ('http ' + r.status));
          err.code = j.error && j.error.code;
          err.status = r.status;
          throw err;
        });
      }
      return r.json();
    });
  }

  /* --------------------------------- events ------------------------------- */

  var evBuf = [];
  var evTimer = null;

  function event(type, meta, sev) {
    evBuf.push({ type: type, seq: state.seq, meta: meta || {}, client_ts: Date.now(), sev: sev || 0 });
    if (evTimer) return;
    evTimer = setTimeout(flushEvents, type === 'PAGE_LEAVE' ? 0 : 1200);
  }
  function flushEvents() {
    evTimer = null;
    if (!evBuf.length) return;
    var batch = evBuf.splice(0, 12);
    call('/event', { type: batch[0].type, seq: batch[0].seq, meta: batch[0].meta, client_ts: batch[0].client_ts }, { timeout: 8000 })
      .catch(function () { evBuf.unshift(batch[0]); });
    if (evBuf.length) { evTimer = setTimeout(flushEvents, 1500); }
  }

  function save(label, tone) {
    var el = els.save;
    if (!el) return;
    el.textContent = label;
    el.className = 'save-state ' + (tone || '');
  }

  /* ------------------------------ answer sending --------------------------- */

  function submitAnswer(value, rt) {
    if (state.busy || !state.item) return;
    var it = state.item;
    state.busy = true;
    lockOptions();
    markSelected(value);
    var payload = {
      code: it.code, seq: it.seq, value: value, rt: rt,
      client_ts: Date.now(), focus_lost: state.focusLost, offline: false
    };
    call('/answer', payload, { timeout: 12000 }).then(function (res) {
      state.focusLost = 0;
      if (res.done) { return finish(res.report || {}); }
      state.busy = false;
      var next = res.next || res;
      if (next && next.item) return renderItem(next);
      return askNext();
    }).catch(function (err) {
      state.busy = false;
      if (err.code === 'INTEGRITY' || err.status === 400) {
        save('پاسخ پذیرفته نشد', 'bad');
        return reload('برای ادامه، صفحه را تازه‌سازی کنید.', err.message);
      }
      pushPending({ c: it.code, s: it.seq, v: value, rt: rt, ts: Date.now() });
      state.queued++;
      save('آفلاین — ذخیره شد (' + fa(state.queued) + ')', 'warn');
      renderNextLocally();
    });
  }

  /** when offline we still advance the queue locally using the known order */
  function renderNextLocally() {
    askNext({ silentOffline: true });
  }

  function askNext(opts) {
    var o = opts || {};
    return call('/next', {}, { timeout: 10000 }).then(function (res) {
      syncQueue();
      if (res.done) return finish({});
      if (res.item) renderItem(res);
      else save('در انتظار پرسش بعدی', 'warn');
    }).catch(function (err) {
      if (!o.silentOffline) save('بدون اتصال — ادامه محلی', 'warn');
      if (state.item) {
        // keep the same item visible; the server will re-serve it after reconnect
        unlockOptions();
      }
      state.busy = false;
    });
  }

  function syncQueue() {
    var list = pending();
    if (!list.length) { if (state.queued) { state.queued = 0; save('همگام شد', 'ok'); } return Promise.resolve(); }
    return call('/sync', { batch: list }, { timeout: 12000 }).then(function (res) {
      if (res.done) { clearPending([]); return finish(res.report || {}); }
      clearPending([]);
      state.queued = 0;
      save('همگام شد', 'ok');
      if (res.next && res.next.item) renderItem(res.next);
      else if (res.applied) return askNext();
    }).catch(function () { save('در انتظار اتصال (' + fa(list.length) + ')', 'warn'); });
  }

  /* -------------------------------- rendering ----------------------------- */

  function renderItem(res) {
    var it = res.item;
    state.item = it;
    state.seq = it.n != null ? it.n - 1 : (res.n != null ? res.n - 1 : state.seq);
    state.n = res.n || it.n;
    state.total = res.total || state.total;
    state.shownAt = Date.now();
    els.stage.hidden = false;
    els.gate.hidden = true;
    els.q.textContent = it.text;
    els.kind.textContent = it.is_attention ? '⚑ پرسش کنترل تمرکز' : (it.hint ? '' : '');
    els.kind.className = 'q-kind' + (it.is_attention ? ' attention' : '');
    if (res.total) els.total.textContent = fa(res.total);
    var pct = res.progress != null ? res.progress : Math.min(95, (it.n / Math.max(20, res.total || 20)) * 100);
    els.bar.style.width = Math.max(2, Math.min(100, pct)) + '%';
    els.n.textContent = fa(state.n);
    buildOptions(it);
    state.busy = false;
    event('PAGE_LOAD_SEQ', { code: it.code, n: state.n }, 0);
    window.scrollTo(0, 0);
  }

  function buildOptions(item) {
    var host = els.opts;
    host.innerHTML = '';
    SCALE.forEach(function (o) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt';
      b.setAttribute('data-v', o.v);
      b.innerHTML = '<span class="num">' + fa(o.v + 1) + '</span><span class="lab">' + o.label + '</span>' +
        (o.hint ? '<span class="oh">' + o.hint + '</span>' : '');
      on(b, 'click', function () { pick(item, o.v, b); });
      on(b, 'contextmenu', function (ev) { ev.preventDefault(); event('CONTEXT_MENU', { where: 'option' }); });
      host.appendChild(b);
    });
    // minimum render time: honest UX rather than a silent rejection server-side
    lockOptions();
    var wait = Math.max(0, (CFG.minRenderMs || 900) - 120);
    var t0 = Date.now();
    var tick = setInterval(function () {
      var left = wait - (Date.now() - t0);
      if (els.timer) els.timer.textContent = left > 0 ? 'آماده‌سازی گزینه‌ها…' : 'می‌توانید انتخاب کنید';
      if (left <= 0) { clearInterval(tick); unlockOptions(); }
    }, 120);
  }

  function lockOptions() {
    var all = els.opts.querySelectorAll('.opt');
    for (var i = 0; i < all.length; i++) { all[i].disabled = true; all[i].classList.add('locked'); }
  }
  function unlockOptions() {
    var all = els.opts.querySelectorAll('.opt');
    for (var i = 0; i < all.length; i++) { all[i].disabled = false; all[i].classList.remove('locked'); }
  }
  function markSelected(v) {
    var all = els.opts.querySelectorAll('.opt');
    for (var i = 0; i < all.length; i++) {
      all[i].classList.remove('locked');
      if (+all[i].getAttribute('data-v') === v) all[i].classList.add('picked');
      else all[i].classList.add('dim');
      all[i].disabled = true;
    }
  }

  function pick(item, value, btn) {
    if (state.busy || btn.disabled) return;
    var rt = Date.now() - state.shownAt;
    state.busy = true;
    event('HINT_OPEN', {}, 0);
    save('در حال ارسال…', '');
    submitAnswer(value, rt);
  }

  function reload(msg, detail) {
    var host = els.q;
    host.innerHTML = '<div class="err-inline"><b>' + (msg || 'چیزی خطا داد.') + '</b>' +
      (detail ? '<p class="mut">' + detail + '</p>' : '') +
      '<button class="btn primary" type="button" onclick="location.reload()">تازه‌سازی صفحه</button></div>';
    els.opts.innerHTML = '';
  }

  function finish(rep) {
    state.finished = true;
    els.stage.hidden = true;
    els.shell.innerHTML = '<div class="fcard center-card"><span class="ok-ico big">✓</span>' +
      '<h2>پاسخ‌های شما ثبت شد</h2>' +
      '<p class="mut">از اینکه وقت گذاشتید سپاسگزاریم. گزارش شما ' +
      (rep.status === 'published' ? 'آماده مشاهده است.' : 'در مرحله بررسی متخصص مرکز است و پس از تأیید قابل مشاهده می‌شود.') +
      '</p><div class="btnrow"><a class="btn primary" href="/p/hall">پیشخوان من</a>' +
      (rep.code ? '<a class="btn" href="/p/report/' + rep.code + '">مشاهده گزارش</a>' : '') + '</div></div>';
    try { if (document.exitFullscreen) document.exitFullscreen(); } catch (e) { }
    if (navigator.sendBeacon) { try { navigator.sendBeacon(API + '/ping?done=1', '{}'); } catch (e) { } }
  }

  /* -------------------------------- blocking ------------------------------- */

  function block(reason, title, text) {
    if (state.finished) return;
    els.block.hidden = false;
    if (title) els.blockTitle.textContent = title;
    if (text) els.blockText.textContent = text;
    event(reason, { at: Date.now() }, 0);
  }
  function unblock() {
    els.block.hidden = true;
    if (!document.fullscreenElement && CFG.fullscreen) tryFullscreen('resume');
    askNext();
  }

  function tryFullscreen(why) {
    if (!CFG.fullscreen) return;
    var el = document.documentElement;
    var req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
    if (!req) { event('FULLSCREEN_UNSUPPORTED', { why: why }, 0); return; }
    try {
      var p = req.call(el);
      if (p && p.catch) p.catch(function () { event('FULLSCREEN_BLOCKED', { why: why }, 0); });
    } catch (e) { event('FULLSCREEN_ERROR', { why: why }, 0); }
  }

  /* --------------------------------- guards -------------------------------- */

  function installGuards() {
    if (CFG.blockCopy) {
      ['copy', 'paste', 'cut'].forEach(function (ev) {
        on(document, ev, function (e) {
          if (state.finished) return;
          e.preventDefault();
          event(ev.toUpperCase(), { where: (e.target && e.target.className) || '' }, 0);
          save('کپی ممنوع', 'warn');
        });
      });
      on(document, 'contextmenu', function (e) {
        if (state.finished) return;
        e.preventDefault();
        event('CONTEXT_MENU', {}, 0);
      });
      on(document, 'selectstart', function (e) {
        if (state.finished) return;
        if (e.target && /input|textarea/i.test(e.target.tagName || '')) return;
        e.preventDefault();
        event('SELECTION', {}, 0);
      });
      on(document, 'dragstart', function (e) { if (!state.finished) e.preventDefault(); });
    }

    on(document, 'keydown', function (e) {
      if (state.finished) return;
      var k = e.key || '';
      // 1..5 answer
      if (/^[1-5]$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        var btn = els.opts.querySelector('.opt[data-v="' + (+k - 1) + '"]');
        if (btn && !btn.disabled) { e.preventDefault(); pick(state.item, +k - 1, btn); }
        return;
      }
      if (e.ctrlKey && e.key && 'acvx'.indexOf(e.key.toLowerCase()) >= 0) { e.preventDefault(); event('SHORTCUT', { k: e.key }, 0); }
      if (e.ctrlKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); event('BEFORE_PRINT', { via: 'ctrl+p' }, 0); }
      if (e.key === 'F12' || (e.ctrlKey && e.shiftKey && ['I', 'J', 'C', 'i', 'j', 'c'].indexOf(e.key) >= 0) || (e.ctrlKey && (e.key === 'u' || e.key === 'U'))) {
        e.preventDefault();
        event('DEVTOOLS_KEY', { k: e.key }, 0);
      }
      if (/^[1-5]$/.test(k)) {
        if (k === state.lastKey) state.sameKeyStreak++; else { state.sameKeyStreak = 1; state.lastKey = k; }
        if (state.sameKeyStreak >= 8) { event('KEY_STUCK', { key: k, streak: state.sameKeyStreak }, 0); state.sameKeyStreak = 0; }
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && state.item) {
        var picked = els.opts.querySelector('.opt.picked');
        if (picked) pick(state.item, +picked.getAttribute('data-v'), picked);
      }
    });

    on(document, 'visibilitychange', function () {
      if (document.hidden) { state.hiddenSince = Date.now(); state.focusLost++; event('VIS_HIDDEN', { n: state.focusLost }, 0); }
      else {
        var away = state.hiddenSince ? Math.round((Date.now() - state.hiddenSince) / 1000) : 0;
        state.hiddenSince = 0;
        if (away > (CFG.maxTabOut || 20)) {
          event('LONG_ABSENCE', { seconds: away }, 0);
          block('TAB_BLOCK', 'به صفحه آزمون بازگردید', 'صفحه ' + fa(away) + ' ثانیه پنهان بود. برای ادامه روی «ادامه آزمون» بزنید؛ این توقف در گزارش ثبت شد.');
        } else event('TAB_RETURN', { seconds: away }, 0);
      }
    });
    on(window, 'blur', function () { state.focusLost++; event('TAB_BLUR', {}, 0); });
    on(window, 'focus', function () { event('TAB_FOCUS', {}, 0); });
    on(window, 'beforeprint', function () { event('BEFORE_PRINT', {}, 0); });
    on(window, 'beforeunload', function (e) {
      if (state.finished) return;
      event('PAGE_LEAVE', { items: state.n }, 0);
      if (pending().length) { try { e.preventDefault(); e.returnValue = ''; } catch (x) { } }
    });
    on(window, 'offline', function () { save('بدون اینترنت', 'warn'); event('OFFLINE', {}, 0); });
    on(window, 'online', function () { event('ONLINE', {}, 0); syncQueue(); });
    on(window, 'resize', debounce(function () {
      if (state.finished) return;
      var w = window.outerWidth - window.innerWidth, h = window.outerHeight - window.innerHeight;
      if (w > 170 || h > 170) event('DEVTOOLS_OPEN', { w: w, h: h }, 0);
      if (window.innerWidth < 320) event('RESIZE_EXTREME', { w: window.innerWidth, h: window.innerHeight }, 0);
    }, 900));
    on(document, 'fullscreenchange', function () {
      var fs = !!document.fullscreenElement || !!document.webkitFullscreenElement;
      els.shell.setAttribute('data-fs', fs ? '1' : '0');
      if (!fs && !state.finished) {
        state.fsExits++;
        event('FULLSCREEN_EXIT', { n: state.fsExits }, 0);
        if (state.fsExits > (CFG.maxFsExit || 3)) {
          block('FS_LIMIT', 'خروج‌های مکرر از تمام‌صفحه', 'چند بار از حالت تمام‌صفحه خارج شدید. برای ادامه روی «ادامه آزمون» بزنید و تمرکزتان را حفظ کنید.');
        }
      }
      if (fs && els.block && els.block.hidden) event('FULLSCREEN_ENTER', {}, 0);
    });
    if (navigator.webdriver) event('AUTOMATION', { webdriver: true }, 0);
  }

  function debounce(fn, ms) {
    var t;
    return function () { clearTimeout(t); t = setTimeout(fn, ms); };
  }

  /* ------------------------------- multi tab ------------------------------- */

  function multiTabGuard() {
    var S = store();
    try {
      var cur = S.getItem(lockKey);
      if (cur) {
        var c = JSON.parse(cur);
        if (c.id && c.id !== myId && Date.now() - c.at < 30000) event('MULTI_TAB', { other: c.id }, 0);
      }
      S.setItem(lockKey, JSON.stringify({ id: myId, at: Date.now() }));
    } catch (e) { }
  }
  var myId = Math.random().toString(36).slice(2, 9);

  /* --------------------------------- clocks -------------------------------- */

  function startClocks() {
    setInterval(function () {
      if (state.finished) return;
      var el = els.elapsed;
      if (el && state.started) {
        var sec = Math.floor((Date.now() - state.started) / 1000);
        el.textContent = pad(Math.floor(sec / 60)) + ':' + pad(sec % 60);
      }
      if (state.item && els.timer && !els.timer.textContent.match(/می‌توانید|آماده/)) {
        var age = Math.floor((Date.now() - state.shownAt) / 1000);
        if (age > 90) event('IDLE', { seconds: age }, 0);
      }
    }, 1000);
    setInterval(function () {
      if (state.finished) return;
      call('/ping', {}, { timeout: 9000 }).then(function (r) {
        if (r && r.finished) finish({ status: 'published' });
        else if (!state.queued) save('ذخیره شد', 'ok');
      }).catch(function () { });
    }, 20000);
    setInterval(multiTabGuard, 15000);
    setInterval(function () { if (Math.abs(state.serverSkew) > 90000) event('CLOCK_SKEW', { ms: state.serverSkew }, 0); }, 30000);
  }

  /* --------------------------------- start --------------------------------- */

  function boot() {
    els.shell = $('#test-shell');
    els.gate = $('[data-gate]');
    els.stage = $('[data-stage]');
    els.block = $('[data-block]');
    els.blockTitle = $('[data-block-title]');
    els.blockText = $('[data-block-text]');
    els.q = $('[data-q]');
    els.opts = $('[data-opts]');
    els.kind = $('[data-kind]');
    els.timer = $('[data-timer]');
    els.save = $('[data-save]');
    els.bar = $('[data-progress]');
    els.n = $('[data-n]');
    els.total = $('[data-total]');
    els.elapsed = $('[data-elapsed]');
    els.help = $('[data-help-modal]');

    on($('[data-start]'), 'click', function () {
      state.started = Date.now();
      tryFullscreen('start');
      multiTabGuard();
      els.gate.hidden = true;
      els.stage.hidden = false;
      save('آماده‌سازی…', '');
      askNext();
    });
    on($('[data-resume]'), 'click', function () { unblock(); });
    on($('[data-finish]'), 'click', function () {
      if (!window.confirm('آیا مطمئنید؟ اگر پرسش‌های کافی پاسخ داده باشید گزارش ساخته می‌شود، در غیر این صورت نتیجه قابل استفاده نخواهد بود.')) return;
      call('/finish', {}, { timeout: 15000 }).then(function (r) { finish(r || {}); }).catch(function (e) { save('خطا در پایان', 'bad'); });
    });
    on($('[data-help]'), 'click', function () { els.help.hidden = false; event('HINT_OPEN', {}, 0); });
    on($('[data-help-close]'), 'click', function () { els.help.hidden = true; });

    installGuards();
    startClocks();
    if (pending().length) { save('بازیابی پاسخ‌ها…', 'warn'); syncQueue(); }
    else save('آماده شروع', '');
  }

  if (document.readyState === 'loading') on(document, 'DOMContentLoaded', boot);
  else boot();
})();
