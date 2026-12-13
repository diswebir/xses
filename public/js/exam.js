/* =====================================================================
   RavanSanj — اجرای آزمون (Client)
   =====================================================================
   - دریافت سوال از سرور (بدون افشای نمره یا کلید)
   - ارسال پاسخ با زمان واکنش
   - جلوگیری از تقلب: کپی/پیست، منوی راست‌کلیک، خروج از تب، تلاش برای
     باز کردن ابزار توسعه‌دهنده، پرش سریع سوال
   - ذخیره پیشرفت محلی (در صورت قطعی موقت) — فقط شناسه پاسخ‌ها
   ===================================================================== */
(function () {
  'use strict';

  const root = document.getElementById('exam-root');
  if (!root) return;
  const uuid = root.getAttribute('data-uuid');
  const csrf = root.getAttribute('data-csrf');
  const initialRemaining = Number(root.getAttribute('data-remaining')) || 45 * 60;

  const $ = (s) => document.querySelector(s);
  const loadingCard = $('#loading-card');
  const questionCard = $('#question-card');
  const doneCard = $('#done-card');
  const errorCard = $('#error-card');
  const likertBox = $('#likert');
  const btnNext = $('#btn-next');
  const qText = $('#q-text');
  const qIndex = $('#q-index');
  const progressFill = $('#progress-fill');
  const progressLabel = $('#progress-label');
  const progressCount = $('#progress-count');
  const timerText = $('#timer-text');
  const timerBox = $('#timer');
  const overlay = $('#cheat-overlay');

  const OPTIONS = [
    { v: 0, label: 'کاملاً مخالفم', short: 'کاملاً مخالف' },
    { v: 1, label: 'مخالفم', short: 'مخالف' },
    { v: 2, label: 'نه موافقم نه مخالف', short: 'نظری ندارم' },
    { v: 3, label: 'موافقم', short: 'موافق' },
    { v: 4, label: 'کاملاً موافقم', short: 'کاملاً موافق' },
  ];

  let current = null;
  let selected = null;
  let presentedAt = 0;
  let submitting = false;
  let finished = false;
  let answeredCount = 0;
  let deadlineMs = Date.now() + initialRemaining * 1000;
  let tabHiddenAt = 0;
  let focusLostCount = 0;
  let overlayOpen = false;

  const toast = window.toast || function () {};

  /** ارسال رویداد ضدتقلب (best-effort) */
  function sendEvent(type, details) {
    try {
      fetch('/exam/' + uuid + '/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_type: type, details: details || '' }),
        credentials: 'same-origin',
        keepalive: true,
      }).catch(() => {});
    } catch (e) {
      /* ignore */
    }
  }

  function showOnly(card) {
    [loadingCard, questionCard, doneCard, errorCard].forEach((c) => c && c.classList.add('hidden'));
    if (card) card.classList.remove('hidden');
  }

  function showError(msg) {
    $('#error-message').textContent = msg || 'خطای نامشخص';
    showOnly(errorCard);
  }

  function renderOptions() {
    if (likertBox.children.length) return;
    OPTIONS.forEach((opt, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'likert-opt';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', 'false');
      btn.setAttribute('data-value', String(opt.v));
      btn.innerHTML =
        '<span class="bubble">' + (i + 1) + '</span>' +
        '<span>' + opt.label + '</span>' +
        '<span class="num">' + '۱۲۳۴۵'[i] + '</span>';
      btn.addEventListener('click', () => selectOption(opt.v));
      likertBox.appendChild(btn);
    });
  }

  function selectOption(v) {
    selected = v;
    Array.prototype.forEach.call(likertBox.children, (btn) => {
      const isSel = Number(btn.getAttribute('data-value')) === v;
      btn.classList.toggle('selected', isSel);
      btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
    });
    btnNext.disabled = false;
  }

  function renderQuestion(q, index, progress) {
    current = q;
    selected = null;
    presentedAt = Date.now();
    qText.textContent = q.text;
    qIndex.textContent = toFa(index || answeredCount + 1);
    answeredCount = (index || 1) - 1;
    updateProgress(progress, index);
    renderOptions();
    Array.prototype.forEach.call(likertBox.children, (b) => b.classList.remove('selected'));
    btnNext.disabled = true;
    showOnly(questionCard);
    qText.focus && qText.setAttribute('tabindex', '-1');
    qText.focus && qText.focus();
  }

  function updateProgress(p, index) {
    const pct = Math.max(2, Math.min(99, Number(p) || 2));
    progressFill.style.width = pct + '%';
    progressLabel.textContent = 'پیشرفت آزمون';
    if (index) progressCount.textContent = 'سوال ' + toFa(index);
  }

  function toFa(n) {
    return String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  }

  async function loadNext() {
    submitting = false;
    try {
      const res = await fetch('/exam/' + uuid + '/data', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      const data = await res.json();
      if (!data.ok) return showError((data.error && data.error.message) || 'خطا در دریافت آزمون');
      const d = data.data;
      if (d.done) return handleDone(d);
      if (d.remainingSec !== null && d.remainingSec !== undefined) deadlineMs = Date.now() + Number(d.remainingSec) * 1000;
      renderQuestion(d.question, d.index, d.progress);
    } catch (e) {
      showError('اتصال به سرور قطع شد. لطفاً اینترنت خود را بررسی کرده و صفحه را بازخوانی کنید.');
    }
  }

  async function submitAnswer() {
    if (submitting || finished) return;
    if (selected === null || selected === undefined) return;
    submitting = true;
    btnNext.disabled = true;
    const btnOrg = btnNext.innerHTML;
    btnNext.innerHTML = '<span class="spinner"></span> ثبت...';
    const reaction = Math.max(300, Date.now() - presentedAt);
    try {
      const res = await fetch('/exam/' + uuid + '/answer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ question_id: current.id, value: selected, reaction_ms: reaction }),
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!data.ok) {
        btnNext.disabled = false;
        btnNext.innerHTML = btnOrg;
        submitting = false;
        if (data.error && data.error.code === 'RATE_LIMIT') {
          toast('سرعت پاسخ‌دهی بسیار زیاد است. کمی درنگ کنید.', 'warning');
          return;
        }
        // ناهمگامی با سرور (مثلاً باز بودن آزمون در تب دیگر): همگام‌سازی دوباره
        if (data.error && (data.error.code === 'ORDER' || data.error.code === 'ANSWER_LOCKED')) {
          toast('وضعیت آزمون به‌روزرسانی شد.', 'info');
          selected = null;
          renderOptions();
          return loadNext();
        }
        return showError((data.error && data.error.message) || 'خطا در ثبت پاسخ');
      }
      if (data.data.done) {
        finished = true;
        return handleDone(data.data);
      }
      const d = data.data;
      renderQuestion(d.question, d.index, d.progress);
      submitting = false;
      btnNext.innerHTML = btnOrg;
    } catch (e) {
      submitting = false;
      btnNext.innerHTML = btnOrg;
      btnNext.disabled = false;
      toast('ثبت پاسخ ناموفق بود؛ دوباره تلاش کنید.', 'error');
    }
  }

  function handleDone(d) {
    finished = true;
    showOnly(doneCard);
    sendEvent('cheat_block', 'finished');
    const url = (d && d.reportUrl) || '/exam/' + uuid + '/report';
    setTimeout(() => {
      window.location.href = url;
    }, 900);
  }

  // ------------------- تایمر -------------------
  function tick() {
    if (finished) return;
    const left = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
    const m = Math.floor(left / 60);
    const s = left % 60;
    timerText.textContent = toFa(m.toString().padStart(2, '0') + ':' + s.toString().padStart(2, '0'));
    timerBox.classList.toggle('warn', left < 300);
    if (left <= 30 && left > 0) {
      timerBox.style.animation = 'pulse 1s infinite';
    }
  }
  setInterval(tick, 1000);
  tick();

  // ------------------- ضدتقلب -------------------
  // ۱) منوی راست‌کلیک
  document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    sendEvent('contextmenu', 'right-click blocked');
    toast('در آزمون، منوی راست‌کلیک غیرفعال است.', 'warning');
  });

  // ۲) کپی/برش/پیست
  ['copy', 'cut', 'paste'].forEach((ev) => {
    document.addEventListener(ev, (e) => {
      e.preventDefault();
      sendEvent(ev, 'blocked');
      toast('کپی و چسباندن در آزمون مجاز نیست.', 'warning');
    });
  });

  // ۳) انتخاب متن (برای جلوگیری از کپی سوال)
  questionCard && (questionCard.style.userSelect = 'none');

  // ۴) کلیدهای میانبر مشکوک
  document.addEventListener('keydown', (e) => {
    // Ctrl+C / Ctrl+V / Ctrl+P / Ctrl+S / F12 / Ctrl+Shift+I
    if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'p', 's', 'u', 'a'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      sendEvent('copy', 'shortcut ' + e.key);
      return;
    }
    if (e.key === 'F12' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(e.key.toLowerCase()))) {
      e.preventDefault();
      sendEvent('devtools_suspect', 'keyboard');
      toast('در آزمون، ابزار توسعه‌دهنده در دسترس نیست.', 'warning');
      return;
    }
    // ۵) پاسخ سریع با کلید ۱..۵
    if (!questionCard.classList.contains('hidden') && !finished) {
      const map = { '1': 0, '2': 1, '3': 2, '4': 3, '5': 4 };
      if (map[e.key] !== undefined) {
        e.preventDefault();
        selectOption(map[e.key]);
      }
      if (e.key === 'Enter' && selected !== null) {
        e.preventDefault();
        submitAnswer();
      }
    }
  });

  // ۶) خروج از تب / مینیمایز
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      tabHiddenAt = Date.now();
      sendEvent('visibility_hidden', 'tab hidden');
    } else {
      const away = tabHiddenAt ? Math.round((Date.now() - tabHiddenAt) / 1000) : 0;
      sendEvent('visibility_visible', 'away ' + away + 's');
      if (away >= 8 && !finished) {
        focusLostCount++;
        openOverlay();
      }
    }
  });

  window.addEventListener('blur', () => {
    if (finished) return;
    focusLostCount++;
    sendEvent('focus_lost', 'window blur');
    if (focusLostCount >= 3) openOverlay();
  });

  let lastFocusGain = 0;
  window.addEventListener('focus', () => {
    if (finished) return;
    const now = Date.now();
    if (now - lastFocusGain > 600) sendEvent('focus_gain', 'window focus');
    lastFocusGain = now;
  });

  // ۷) چند تب هم‌زمان
  try {
    const bc = new BroadcastChannel('rs-exam-' + uuid);
    bc.onmessage = (ev) => {
      if (ev.data === 'ping') bc.postMessage('pong');
      if (ev.data === 'pong') {
        sendEvent('multi_tab', 'another tab detected');
        toast('آزمون در تب دیگری باز است. لطفاً فقط یک تب فعال داشته باشید.', 'warning');
      }
    };
    bc.postMessage('ping');
  } catch (e) {
    /* ignore */
  }

  // ۸) اگر کپی سوال از طریق devtools رخ داد، بررسی انتخاب متن
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection && document.getSelection();
    if (sel && String(sel).trim().length > 25) {
      sendEvent('copy', 'text selection');
    }
  });

  function openOverlay() {
    if (!overlay || overlayOpen) return;
    overlayOpen = true;
    overlay.classList.remove('hidden');
    overlay.style.display = 'flex';
    cheatedPending = true;
  }

  let cheatedPending = false;
  const btnResume = document.getElementById('btn-resume');
  if (btnResume) {
    btnResume.addEventListener('click', () => {
      overlay.classList.add('hidden');
      overlay.style.display = 'none';
      overlayOpen = false;
      if (current) presentedAt = Date.now();
      if (cheatedPending) {
        cheatedPending = false;
        toast('ادامه آزمون. لطفاً در صفحه آزمون بمانید.', 'info');
      }
    });
  }

  // ۹) کشتن paste در input ها (اگر جایی ظاهر شود)
  document.addEventListener('paste', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      e.preventDefault();
      sendEvent('paste', 'input paste');
    }
  });

  // ------------------- رویدادها -------------------
  btnNext.addEventListener('click', submitAnswer);

  // ذخیره هشدار خروج از صفحه
  window.addEventListener('beforeunload', (e) => {
    if (!finished && answeredCount > 3) {
      e.preventDefault();
      e.returnValue = 'آزمون هنوز تمام نشده است. آیا مطمئن هستید؟';
      return e.returnValue;
    }
  });

  // ------------------- شروع -------------------
  renderOptions();
  loadNext();

  // به‌روزرسانی هر ۲۰ ثانیه (برای همگام‌سازی مهلت و ادامه از سرور)
  setInterval(() => {
    if (finished || submitting) return;
    // فقط تایمر را با سرور همگام کن
    fetch('/exam/' + uuid + '/data', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && j.data && j.data.remainingSec !== null && j.data.remainingSec !== undefined) {
          deadlineMs = Date.now() + Number(j.data.remainingSec) * 1000;
        }
      })
      .catch(() => {});
  }, 20000);
})();
