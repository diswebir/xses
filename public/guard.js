// Client-side assist for the test page: reports focus loss and blocks copy/paste.
// This is a deterrent and a signal for the clinician; the server enforces the rules.
(function () {
  'use strict';
  var body = document.body;
  var eventUrl = body && body.getAttribute('data-event-url');
  var csrfInput = document.querySelector('input[name="_csrf"]');

  function send(type) {
    if (!eventUrl) return;
    try {
      fetch(eventUrl, {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfInput ? csrfInput.value : '' },
        body: JSON.stringify({ type: type }),
      });
    } catch (e) { /* ignore */ }
  }

  if (eventUrl) {
    document.addEventListener('visibilitychange', function () {
      send(document.visibilityState === 'hidden' ? 'visibility_hidden' : 'visibility_visible');
    });
    window.addEventListener('blur', function () { send('window_blur'); });
    ['copy', 'cut', 'paste'].forEach(function (t) {
      document.addEventListener(t, function (ev) { ev.preventDefault(); send(t); });
    });
    document.addEventListener('contextmenu', function (ev) { ev.preventDefault(); send('contextmenu'); });
    document.addEventListener('keydown', function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && ['c', 'v', 'x', 'u', 's', 'p'].indexOf(ev.key.toLowerCase()) !== -1) ev.preventDefault();
    });
    document.addEventListener('selectstart', function (ev) { if (!ev.target.closest || !ev.target.closest('input,textarea')) ev.preventDefault(); });
  }

  // Confirm dialogs without inline handlers (CSP-friendly).
  document.addEventListener('submit', function (ev) {
    var msg = ev.target && ev.target.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) ev.preventDefault();
  });
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-action="print"]');
    if (b) window.print();
  });
})();
