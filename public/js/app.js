/* RavanSanj — اسکریپت عمومی کاربری */
(function () {
  'use strict';
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.prototype.slice.call((el || document).querySelectorAll(s));

  // بستن خودکار توست‌ها
  $$('[data-autohide]').forEach((t) => {
    setTimeout(() => {
      t.style.transition = 'opacity .4s, transform .4s';
      t.style.opacity = '0';
      t.style.transform = 'translateY(8px)';
      setTimeout(() => t.remove(), 420);
    }, 4600);
  });

  // دکمه‌های با data-toggle (نمایش/پنهان)
  $$('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.getAttribute('data-toggle'));
      if (target) target.classList.toggle('hidden');
    });
  });

  // کپی متن
  $$('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const text = btn.getAttribute('data-copy');
      try {
        await navigator.clipboard.writeText(text);
        toast('کپی شد');
      } catch (e) {
        toast('کپی نشد؛ دستی انتخاب کنید', 'error');
      }
    });
  });

  // تأیید برای فرم‌های حذف/غیرفعال
  $$('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      if (!window.confirm(form.getAttribute('data-confirm'))) e.preventDefault();
    });
  });

  // ارسال فرم‌های ساده با CSRF از هدر
  const csrf = $('meta[name="csrf-token"]') ? $('meta[name="csrf-token"]').content : '';

  window.api = async function (method, url, body) {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-CSRF-Token': csrf,
      },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      const msg = (data.error && data.error.message) || 'خطا در انجام عملیات';
      throw new Error(msg);
    }
    return data;
  };

  window.toast = function (msg, type) {
    const wrap = $('.toast-wrap') || (() => {
      const w = document.createElement('div');
      w.className = 'toast-wrap';
      document.body.appendChild(w);
      return w;
    })();
    const el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .4s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 420);
    }, 3800);
  };

  // تب‌ها
  $$('[data-tabs]').forEach((group) => {
    const tabs = $$('[data-tab]', group);
    const panels = $$('[data-tab-panel]', group);
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        panels.forEach((p) => p.classList.add('hidden'));
        tab.classList.add('active');
        const target = group.querySelector('[data-tab-panel="' + tab.getAttribute('data-tab') + '"]');
        if (target) target.classList.remove('hidden');
      });
    });
  });
})();
