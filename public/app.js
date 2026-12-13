(function () {
  // شمارش خروج از تب/پنجره (نشانه تقلب احتمالی) و جلوگیری از کپی/راست‌کلیک در صفحه آزمون
  var key = 'psy-tabs';
  var tabs = parseInt(sessionStorage.getItem(key) || '0', 10);
  var isTest = document.body.getAttribute('data-test') === '1';
  if (isTest) {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { tabs += 1; sessionStorage.setItem(key, String(tabs)); }
    });
    ['copy', 'cut', 'paste', 'contextmenu'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); });
    });
    var h = document.getElementById('tabsField');
    if (h) {
      var sync = function () { h.value = String(tabs); };
      document.getElementById('answerForm') && document.getElementById('answerForm').addEventListener('submit', sync);
      sync();
    }
    // جلوگیری از بازگشت با دکمه Back به سؤال قبلی: صفحه را از کش خارج می‌کنیم
    window.addEventListener('pageshow', function (e) { if (e.persisted) window.location.reload(); });
  }
  var pr = document.querySelector('[data-print]');
  if (pr) pr.addEventListener('click', function () { window.print(); });
  // نشانه‌گذاری مرورگر: پاسخ‌ها فقط با کلیک ثبت می‌شوند؛ دکمه‌ها پس از ارسال غیرفعال می‌شوند
  var form = document.getElementById('answerForm');
  if (form) {
    form.addEventListener('submit', function () {
      var buttons = form.querySelectorAll('button');
      for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
    });
  }
})();
