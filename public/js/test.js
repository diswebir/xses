/* xses — منطق صفحه‌ی آزمون (بدون وابستگی). هر پاسخ فقط برای آیتمی پذیرفته می‌شود که سرور همین الان داده است. */
(function () {
  'use strict';
  var root = document.getElementById('test-root');
  if (!root) return;
  var token = root.getAttribute('data-token');
  var nonce = root.getAttribute('data-nonce');
  var base = '/t/' + encodeURIComponent(token);
  var itemEl = document.getElementById('item');
  var statusEl = document.getElementById('status');
  var counterEl = document.getElementById('counter');
  var barEl = document.getElementById('bar');
  var overlay = document.getElementById('overlay');
  var buttons = Array.prototype.slice.call(document.querySelectorAll('#scale button'));
  var current = null;
  var busy = false;
  var finished = false;

  /* ---- ضد تقلب در حد مرورگر ---- */
  ['contextmenu', 'copy', 'cut', 'paste', 'selectstart', 'dragstart'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { e.preventDefault(); });
  });
  document.addEventListener('keydown', function (e) {
    var k = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'a', 'u', 's', 'p', 'j'].indexOf(k) !== -1) e.preventDefault();
    if (k === 'printscreen') e.preventDefault();
    if (/^[1-5]$/.test(k) && !busy && current) answer(Number(k));
  });

  var lastReport = 0;
  function reportHidden() {
    if (finished) return;
    var now = Date.now();
    if (now - lastReport < 2000) return; // جلوگیری از شمارش دوباره‌ی همان خروج
    lastReport = now;
    showOverlay(true);
    post('/api/event', { type: 'hidden' }).catch(function () { /* ignore */ });
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) reportHidden(); });
  window.addEventListener('blur', function () { reportHidden(); });

  function showOverlay(on) {
    overlay.classList.toggle('on', !!on);
    buttons.forEach(function (b) { b.disabled = !!on; });
  }
  document.getElementById('ov-close').addEventListener('click', function () {
    showOverlay(false);
    if (current) setButtons(false);
  });

  function setButtons(disabled) {
    buttons.forEach(function (b) { b.disabled = disabled; });
  }

  function headers() {
    return { 'Content-Type': 'application/json', 'X-Nonce': nonce };
  }

  function post(path, body) {
    return fetch(base + path, { method: 'POST', headers: headers(), body: JSON.stringify(body), credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: {} }; }); });
  }

  function get(path) {
    return fetch(base + path, { headers: { 'X-Nonce': nonce }, credentials: 'same-origin' })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }, function () { return { status: r.status, body: {} }; }); });
  }

  function stale() {
    itemEl.textContent = 'این آزمون در پنجره‌ی دیگری باز شده است.';
    statusEl.textContent = 'برای ادامه، فقط یک پنجره‌ی آزمون را باز نگه دارید و صفحه را دوباره بارگذاری کنید.';
    setButtons(true);
  }

  function finish() {
    finished = true;
    window.location.href = base + '/done';
  }

  function render(data) {
    current = data.item;
    itemEl.textContent = current.text;
    var p = data.progress || {};
    counterEl.textContent = 'پاسخ‌های ثبت‌شده: ' + (p.answered || 0);
    var pct = Math.min(100, Math.round(((p.domainsDone || 0) / (p.domainsTotal || 5)) * 100));
    barEl.style.width = pct + '%';
    statusEl.textContent = '';
    setButtons(false);
  }

  function loadNext(attempt) {
    attempt = attempt || 0;
    return get('/api/next').then(function (res) {
      if (res.status === 409 && res.body && res.body.error === 'STALE_TAB') return stale();
      if (res.status === 429) { statusEl.textContent = 'کمی صبر کنید…'; return setTimeout(function () { loadNext(attempt + 1); }, 2000); }
      if (res.status !== 200) {
        if (attempt < 3) return setTimeout(function () { loadNext(attempt + 1); }, 1500);
        statusEl.textContent = 'اتصال برقرار نشد. صفحه را دوباره باز کنید.';
        return;
      }
      if (res.body.done) return finish();
      render(res.body);
    }).catch(function () {
      if (attempt < 4) return setTimeout(function () { loadNext(attempt + 1); }, 1500);
      statusEl.textContent = 'اتصال قطع شد. اتصال اینترنت را بررسی و صفحه را دوباره باز کنید.';
    });
  }

  function answer(v) {
    if (busy || !current) return;
    busy = true;
    setButtons(true);
    statusEl.textContent = 'در حال ثبت…';
    post('/api/answer', { itemId: current.id, value: v }).then(function (res) {
      busy = false;
      if (res.status === 409 && res.body && res.body.error === 'STALE_TAB') return stale();
      if (res.status === 409) { current = null; return loadNext(); }
      if (res.status !== 200) { statusEl.textContent = 'ثبت انجام نشد؛ دوباره تلاش کنید.'; setButtons(false); return; }
      if (res.body.done) return finish();
      current = null;
      loadNext();
    }).catch(function () {
      busy = false;
      statusEl.textContent = 'اتصال قطع شد؛ دوباره انتخاب کنید.';
      setButtons(false);
    });
  }

  buttons.forEach(function (b) {
    b.addEventListener('click', function () { answer(Number(b.getAttribute('data-v'))); });
  });

  loadNext();
})();
