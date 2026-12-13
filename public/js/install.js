/* Install Wizard — اسکریپت تعاملات */
(function () {
  'use strict';

  const $ = (s, el) => (el || document).querySelector(s);

  // تست اتصال دیتابیس
  const testBtn = $('#btn-test-db');
  const resultBox = $('#db-test-result');
  if (testBtn && resultBox) {
    testBtn.addEventListener('click', async function () {
      const form = $('#db-form');
      if (!form) return;
      const data = {
        host: form.host.value,
        port: form.port.value,
        user: form.user.value,
        password: form.password.value,
        name: form.name.value,
      };
      testBtn.disabled = true;
      const original = testBtn.innerHTML;
      testBtn.innerHTML = '<span class="spinner"></span> در حال تست...';
      resultBox.innerHTML = '';
      try {
        const r = await fetch('/install/step2/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const j = await r.json();
        if (j.ok) {
          resultBox.innerHTML =
            '<div class="alert alert-success"><span class="ico">✓</span><div><b>اتصال موفق بود.</b><br><span class="small">نسخه MySQL: ' +
            escapeHtml(j.info.version) +
            '</span></div></div>';
        } else {
          resultBox.innerHTML =
            '<div class="alert alert-danger"><span class="ico">✕</span><div><b>اتصال ناموفق:</b><br><span class="small">' +
            escapeHtml(j.error || 'خطای نامشخص') +
            '</span></div></div>';
        }
      } catch (e) {
        resultBox.innerHTML =
          '<div class="alert alert-danger"><span class="ico">✕</span><div>' + escapeHtml(e.message) + '</div></div>';
      } finally {
        testBtn.disabled = false;
        testBtn.innerHTML = original;
      }
    });
  }

  // نمایش حالت بارگذاری در نصب نهایی
  const installForm = $('#install-form');
  if (installForm) {
    installForm.addEventListener('submit', function () {
      const btn = $('#btn-install');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span> در حال نصب، لطفاً صبر کنید...';
      }
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
})();
