(function () {
  var btn = document.getElementById('testDb');
  if (!btn) return;
  btn.addEventListener('click', function () {
    var f = document.getElementById('installForm');
    var out = document.getElementById('testResult');
    out.textContent = 'در حال تست...';
    var data = new URLSearchParams(new FormData(f));
    fetch('/install/test', { method: 'POST', body: data, credentials: 'same-origin' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        out.textContent = j.ok ? 'اتصال موفق ✔ (MySQL ' + j.version + ')' : j.message;
        out.className = j.ok ? 'ok-text' : 'bad-text';
      })
      .catch(function () { out.textContent = 'خطا در ارتباط با سرور'; });
  });
})();
