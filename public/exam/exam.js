/* رازی — اجرای آزمون توسط مراجع
   قرارداد دقیق با server/routes/client.js:
     GET  /api/client/session?token=   → {csrf, session, center, test, form, prefill, needs_pin, strict_identity}
     POST /api/client/enroll  {token, first_name, last_name, national_id, birth_date, gender, consent, pin}
     POST /api/client/start   {token, minutes, fullscreen} → {mode, minutes, total_estimate, anti}
     GET  /api/client/next?token=      → {item:{code,text,hint,kind}, progress:{asked,estimate,percent,domains,remaining}} | {done:true}
     POST /api/client/answer  {token, code, value:0..4, rt} → {done:false, progress} | {done:true, result}
     POST /api/client/event   {token, type, info} → {action:'none|warn|lock|void', score, critical}
     POST /api/client/heartbeat {token} → {left,status,asked}
     POST /api/client/finish  {token,reason} → {result} ; GET /api/client/result?token= → {status,show_report,report_code,summary,verdict}
*/
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  // گزینه‌ها از مقیاس سرور (server/data/bank/POOL.json) پر می‌شوند؛ این فقط پیش‌فرض است
  let OPTS = [
    { v: 0, t: 'شدیداً مخالفم', c: '#1d4ed8' }, { v: 1, t: 'مخالفم', c: '#3b82f6' }, { v: 2, t: 'نظری ندارم', c: '#94a3b8' },
    { v: 3, t: 'موافقم', c: '#f59e0b' }, { v: 4, t: 'بشدت موافقم', c: '#b45309' },
  ];
  function useScale(sc) {
    if (!sc || !Array.isArray(sc.options) || sc.options.length !== 5) return;
    OPTS = sc.options.map((o) => ({ v: Number(o.v), t: o.label || o.short, c: o.color || '#1d4ed8' }));
    if (sc.instruction) S.instruction = sc.instruction;
  }
  const BAND = { VL: ['خیلی پایین', '#7c3aed'], L: ['پایین', '#2563eb'], AV: ['متوسط', '#0d9488'], H: ['بالا', '#d97706'], VH: ['خیلی بالا', '#dc2626'] };
  const S = { token: null, sess: {}, item: null, asked: 0, est: null, pct: 0, anti: null, deadline: null, phase: 'boot', firstAt: 0, lockTo: 0, tT: null, hT: null, fsAsked: false };

  /* ---------------- helpers ---------------- */
  const tokenFrom = () => { const m = /^\/e\/([A-Za-z0-9]{6,40})/.exec(location.pathname); if (m) return m[1]; const q = new URLSearchParams(location.search); return q.get('token') || q.get('t'); };
  function render(h) { $('#stage').innerHTML = h; }
  function note(msg) { if (!msg) return; UI.toast(msg, 'warn', 5000); }
  async function ping(type, info) {
    if (!S.token || S.phase === 'done') return null;
    try {
      const d = await UI.api('/api/client/event', { method: 'POST', body: { token: S.token, type, info: String(info || '').slice(0, 110) }, silent: true });
      if (d && d.action === 'void') return block('به دلیل تخلف در محیط اجرا، این جلسه باطل شد. با منشی مرکز گفت‌وگو کنید.');
      if (d && d.action === 'lock') setLock(15);
      else if (d && d.action === 'warn') note('رفتار غیرمتعارف ثبت شد. آزمون را در همان پنجره ادامه دهید.');
      return d;
    } catch (e) { return null; }
  }
  function setLock(sec) {
    S.lockTo = Date.now() + sec * 1000;
    render('<div class="excard"><div class="lock"><b>🔒</b>موقتاً قفل شد<p class="mini">به دلیل رفتارهای ثبت‌شده در محیط آزمون، چند لحظه باید صبر کنید. اگر ادامه‌دار باشد جلسه باطل می‌شود.</p><div class="mini" id="cd"></div></div></div>');
    clearInterval(S.lT);
    S.lT = setInterval(() => {
      const left = S.lockTo - Date.now();
      if (left <= 0) { clearInterval(S.lT); if (S.item) drawQ(); else nextQ(); }
      else if ($('#cd')) $('#cd').textContent = 'بازگشت به آزمون تا ' + UI.fa(Math.ceil(left / 1000)) + ' ثانیه';
    }, 700);
  }

  /* ---------------- خطاهای کلیدی ---------------- */
  function block(msg) {
    S.phase = 'closed'; stopLoops(); exitFs();
    render('<div class="excard"><div class="notice bad">' + UI.esc(msg) + '</div><h1>ادامه این آزمون ممکن نیست</h1>' +
      '<p class="mini">با پرسنل ' + UI.esc((S.info && S.info.center.name) || 'مرکز') + ' صحبت کنید تا در صورت امکان کد جدیدی صادر شود.</p>' +
      '<button class="bigbtn ghost" id="rl">تازه‌سازی</button><a class="bigbtn go" href="/">بازگشت</a></div>');
    $('#rl').onclick = () => location.reload();
  }
  function retry(e) {
    render('<div class="excard"><div class="notice bad">ارتباط برقرار نشد</div><h1>اتصال اینترنت را بررسی کنید</h1>' +
      '<p class="mini">تا اینجا ' + UI.fa(S.asked) + ' پاسخ شما روی سرور ذخیره شده است. بعد از آمدن اینترنت، دکمه زیر را بزنید؛ از همان سوال ادامه می‌دهید.</p>' +
      '<button class="bigbtn go" id="r">تلاش دوباره</button><div class="mini center" style="margin-top:10px">' + UI.esc(e.message) + '</div></div>');
    $('#r').onclick = () => nextQ();
  }

  /* ---------------- ۱) باز کردن کد ---------------- */
  async function boot() {
    S.token = tokenFrom();
    if (!S.token) return askToken();
    render('<div class="excard"><h1>در حال اتصال…</h1><div class="prog"><i style="width:40%"></i></div><p class="mini">کد شما روی سرور بررسی می‌شود.</p></div>');
    let d;
    try { d = await UI.api('/api/client/session?token=' + S.token, { silent: true }); }
    catch (e) {
      if (e.code === 'E_DONE') return doneView(null, 'این آزمون قبلاً ثبت شده است.');
      return block(e.message);
    }
    UI.setCsrf(d.csrf);
    S.info = d; S.sess = d.session; useScale(d.scale);
    $('#cn').textContent = d.center.name;
    $('#tn').textContent = d.test.title;
    document.title = d.test.title + ' — ' + d.center.name;
    ping('session_opened', 'باز شدن صفحه آزمون');
    if (d.session.status === 'submitted') return doneView(null, 'پاسخ‌های این جلسه ثبت شده است.');
    if (d.session.enrolled && d.session.status === 'in_progress') { note('ادامه آزمون از جایی که قطع شدید.'); return enter(true); }
    if (d.session.enrolled) return enter(false);
    return legal();
  }
  function askToken() {
    render('<div class="excard"><h1>QR را اسکن کنید</h1><p class="mini">کد دعوت را از منشی ' + UI.esc('مرکز') + ' بگیرید. اگر لینک کامل را کپی کرده‌اید، اینجا جای‌گذاری کنید.</p>' +
      '<div class="row" style="gap:8px;margin-top:14px"><input id="tk" placeholder="کد دعوت یا لینک کامل" style="padding:12px;border:1px solid #cbd5e1;border-radius:12px;min-width:min(340px,78vw);font-size:1rem">' +
      '<button class="bigbtn go" id="ok">ادامه</button></div></div>');
    $('#ok').onclick = () => {
      const v = $('#tk').value.trim(); const m = /\/e\/([A-Za-z0-9]+)/.exec(v);
      if (!v) return;
      history.replaceState(null, '', '/e/' + (m ? m[1] : v.replace(/[^A-Za-z0-9]/g, '')));
      boot();
    };
  }

  /* ---------------- ۲) رضایت‌نامه ---------------- */
  function legal() {
    const d = S.info;
    render('<div class="excard"><span class="tag">' + UI.esc(d.center.name) + (d.center.city ? ' · ' + UI.esc(d.center.city) : '') + '</span>' +
      '<h1>' + UI.esc(d.test.title) + '</h1><p class="mini">' + UI.esc(d.test.subtitle || '') + '</p>' +
      '<ul class="legal">' +
      '<li>پاسخ‌ها یکی‌یکی روی سرور ذخیره می‌شود؛ اگر اینترنت قطع شود، از همان‌جا ادامه می‌دهید.</li>' +
      '<li>پیش از زدن گزینه، خودتان را در آن موقعیت تصور کنید؛ اولین قضاوت معمولاً درست‌ترین است.</li>' +
      '<li>در این آزمون گزینه «درست» یا «غلط» وجود ندارد. صادقانه پاسخ دهید تا نتیجه به درد شما بخورد.</li>' +
      '<li>این سوال‌ها سنجش هوش یا ارزش انسانی شما نیست؛ فقط شیوه همیشگی رفتار شما را توصیف می‌کند.</li>' +
      '<li>پاسخ‌ها و گزارش فقط در اختیار ' + UI.esc(d.center.name) + ' قرار می‌گیرد.</li>' +
      '<li>مدت تقریبی: ' + UI.fa(d.test.minutes || 35) + ' دقیقه · تعداد سوالات: حدود ' + UI.fa(d.form.est || 40) + '</li></ul>' +
      '<div class="steps"><div class="done"><b>۱</b><span>کد دعوت</span></div><div><b>۲</b><span>مشخصات</span></div><div><b>۳</b><span>پاسخ‌ها</span></div><div><b>۴</b><span>پایان</span></div></div>' +
      '<button class="bigbtn go" id="nx">می‌پذیرم — ادامه</button></div>');
    $('#nx').onclick = gate;
  }

  /* ---------------- ۳) ثبت‌نام ---------------- */
  function gate() {
    const pf = (S.info && S.info.prefill) || {};
    render('<div class="excard"><span class="tag">گام ۲ از ۴</span><h1>مشخصات خود را وارد کنید</h1>' +
      '<p class="mini">' + (S.info.strict_identity
        ? 'همان نام و کد ملی‌ای را بنویسید که منشی در پرونده ثبت کرده است؛ سامانه آن را هم‌خوانی می‌کند.'
        : 'این اطلاعات برای ساخت پرونده در مرکز استفاده می‌شود.') + '</p>' +
      '<div class="grid2f">' +
      fld('نام', 'f', pf.first_name) + fld('نام خانوادگی', 'l', pf.last_name) +
      fld('کد ملی', 'n', '', '۱۰ رقم') + fld('تاریخ تولد (شمسی)', 'b', '', '۱۳۷۰/۰۵/۱۲') +
      '<div><label>جنسیت</label><div class="opts" style="grid-template-columns:1fr 1fr">' +
      '<label class="opt" style="padding:12px 14px"><input type="radio" name="g" value="m" style="margin-inline-end:6px">مرد</label>' +
      '<label class="opt sel" style="padding:12px 14px"><input type="radio" name="g" value="f" checked style="margin-inline-end:6px">زن</label></div></div>' +
      (S.info.needs_pin ? '<div><label>کد ۴ رقمی</label><input id="pin" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="۱۲۳۴"><div class="hint">کدی که منشی همراه QR به شما داده است.</div></div>' : '') +
      '</div><div class="err" id="err"></div>' +
      '<label class="check" style="margin-top:8px"><input type="checkbox" id="cs" checked><span>رضایت‌نامه را خواندم و با ذخیره و بررسی پاسخ‌هایم توسط مرکز موافقم.</span></label>' +
      '<button class="bigbtn go" id="go">ورود به آزمون</button></div>');
    $('#go').onclick = enroll;
  }
  function fld(l, id, v, ph) { return '<div><label>' + l + '</label><input id="' + id + '" value="' + UI.esc(v || '') + '" placeholder="' + UI.esc(ph || '') + '"></div>'; }
  async function enroll() {
    const g = (i) => ($('#' + i) ? $('#' + i).value.trim() : '');
    const errBox = $('#err');
    const bad = (m) => { errBox.textContent = m; errBox.hidden = false; if (navigator.vibrate) navigator.vibrate(70); $('#go').disabled = false; };
    errBox.hidden = true; $('#go').disabled = true;
    if (!$('#cs').checked) return bad('برای ادامه باید رضایت‌نامه را بپذیرید.');
    if (g('f').replace(/\s/g, '').length < 2 || g('l').replace(/\s/g, '').length < 2) return bad('نام و نام خانوادگی را کامل بنویسید.');
    const nid = UI.denum(g('n')).replace(/\D/g, '');
    if (nid && nid.length < 10) return bad('کد ملی باید ۱۰ رقم باشد (یا آن را خالی بگذارید).');
    const birth = UI.denum(g('b'));
    try {
      await UI.api('/api/client/enroll', { method: 'POST', body: {
        token: S.token, first_name: g('f'), last_name: g('l'), national_id: nid, birth_date: birth,
        gender: (document.querySelector('input[name=g]:checked') || {}).value || 'f', consent: true, pin: UI.denum(g('pin')),
      } });
      S.sess.enrolled = true; S.sess.status = 'queued';
      return enter(false);
    } catch (e) { bad(e.message); }
  }

  /* ---------------- ۴) شروع ---------------- */
  async function enter(resume) {
    render('<div class="excard"><h1>آماده‌سازی سوالات…</h1><div class="prog"><i style="width:45%"></i></div>' +
      '<p class="mini">سامانه سوالات را متناسب با پاسخ‌های قبلی شما انتخاب می‌کند تا با سوال کمتر، دقت بهتری بگیرد.</p></div>');
    try {
      if (!resume) {
        const st = await UI.api('/api/client/start', { method: 'POST', body: { token: S.token, fullscreen: !!document.fullscreenElement } });
        S.anti = st.anti; S.est = st.total_estimate; S.mode = st.mode; useScale(st.scale);
        if (st.progress) { S.asked = st.progress.asked; S.pct = st.progress.percent; }
        S.deadline = Date.now() + (st.minutes || 40) * 60000;
        $('#mode').innerHTML = '<span class="tag info">' + (st.mode === 'adaptive' ? 'سوالات هوشمند' : 'فرم استاندارد') + '</span>';
      } else {
        S.mode = (S.info && S.info.form && S.info.form.mode) || 'adaptive';
        if (S.sess.deadline_at) S.deadline = new Date(String(S.sess.deadline_at).replace(' ', 'T') + 'Z').getTime();
        $('#mode').innerHTML = '<span class="tag info">ادامه آزمون</span>';
      }
      if (!S.anti || S.anti.require_fullscreen !== false) askFs();
      S.phase = 'quiz'; startLoops();
      return nextQ();
    } catch (e) { if (e.status === 409) { S.phase = 'quiz'; return nextQ(); } block(e.message); }
  }
  async function nextQ() {
    if (S.lockTo > Date.now()) return;
    let d;
    try { d = await UI.api('/api/client/next?token=' + S.token); }
    catch (e) { if (e.status === 403 || e.status === 410) return block(e.message); return retry(e); }
    if (d.done) return finish(d.reason);
    S.item = d.item; S.asked = d.progress.asked; S.est = d.progress.estimate || S.est; S.pct = d.progress.percent;
    if (d.resume) ping('resume', 'بازیابی جلسه پس از قطعی');
    drawQ(d.progress);
  }

  /* ---------------- ۵) سوال ---------------- */
  function drawQ(p) {
    const q = S.item;
    if (!q) return nextQ();
    S.firstAt = Date.now();
    const isAtt = q.kind === 'attention', isV = q.kind === 'validity_sd';
    const lbl = UI.fa(S.asked + 1) + (S.est ? ' / ~' + UI.fa(S.est) : '');
    $('#foot').innerHTML = '<span class="mini">سوال ' + lbl + ' · ' + UI.fa(p.percent) + '٪' + (p.remaining != null ? ' · باقی‌مانده: حدود ' + UI.fa(p.remaining) : '') + '</span>';
    render('<div class="excard"><div class="prog"><i style="width:' + Math.max(3, p.percent) + '%"></i></div>' +
      '<div class="qmeta"><span>سوال ' + lbl + '</span><span class="sp"></span>' +
      (isAtt ? '<span class="tag warn">سنجش دقت</span>' : isV ? '<span class="tag info">کنترل</span>' : '<span class="tag">' + UI.fa(p.percent) + '٪</span>') + '</div>' +
      (isAtt ? '<div class="notice">این سوال برای سنجش دقت شماست. لطفاً با حوصله بخوانید و گزینه درست را بزنید.</div>' : '') +
      '<p class="qtext">' + UI.esc(q.text) + '</p>' +
      (q.hint ? '<p class="qhint">' + UI.esc(q.hint) + '</p>' : '') +
      '<div class="opts">' + OPTS.map((o) => '<button class="opt" data-v="' + o.v + '"><span style="background:' + o.c + '"></span>' + UI.esc(o.t) + '</button>').join('') + '</div>' +
      (S.instruction ? '<p class="qhint">' + UI.esc(S.instruction) + '</p>' : '') +
      '<div class="row" style="margin-top:14px"><span class="mini" id="sv"></span><span class="sp"></span><span class="mini">' + (S.mode === 'adaptive' ? 'سوالات بعدی بر اساس پاسخ شما انتخاب می‌شود' : '') + '</span></div></div>');
    $('#stage').querySelectorAll('.opt').forEach((b) => {
      b.onclick = () => {
        if (S.lockTo > Date.now()) return;
        $('#stage').querySelectorAll('.opt').forEach((x) => x.classList.remove('sel'));
        b.classList.add('sel');
        send(Number(b.dataset.v));
      };
    });
    document.onkeydown = (e) => {
      const i = ['1', '2', '3', '4', '5'].indexOf(e.key);
      if (i >= 0) { e.preventDefault(); $('#stage').querySelectorAll('.opt')[i].click(); }
      if (['ArrowLeft', 'ArrowRight'].indexOf(e.key) >= 0) {
        const all = Array.prototype.slice.call($('#stage').querySelectorAll('.opt'));
        const cur = all.findIndex((x) => x.classList.contains('sel'));
        const nx = all[Math.max(0, Math.min(4, cur + (e.key === 'ArrowLeft' ? 1 : -1)))];
        if (nx) nx.focus();
      }
    };
  }
  async function send(value) {
    if (!S.item || S.lockTo > Date.now()) return;
    const rt = Math.max(0, Date.now() - S.firstAt);
    const code = S.item.code;
    $('#sv').textContent = 'در حال ذخیره…';
    let d;
    try { d = await UI.api('/api/client/answer', { method: 'POST', body: { token: S.token, code, value, rt } }); }
    catch (e) {
      $('#sv').textContent = '';
      if (e.status === 409) { ping('out_of_order', e.message); return nextQ(); }
      if (e.status === 403 || e.status === 410) return block(e.message);
      return retry(e);
    }
    S.asked = d.progress.asked; S.pct = d.progress.percent; S.item = null;
    if (d.done) return finish((d.result && d.result.reason) || 'auto', d.result);
    nextQ();
  }

  /* ---------------- ۶) پایان ---------------- */
  async function finish(reason, res) {
    S.phase = 'done'; stopLoops(); exitFs(); document.onkeydown = null;
    render('<div class="excard"><h1>در حال محاسبه نتیجه…</h1><div class="prog"><i style="width:85%"></i></div></div>');
    ping('submit', 'پایان آزمون (' + reason + ')');
    let d = null;
    try { d = await UI.api('/api/client/result?token=' + S.token, { silent: true }); } catch (e) { void e; }
    return doneView(d, reason === 'timeout' ? 'مهلت زمانی به پایان رسید و پاسخ‌های ثبت‌شده شما محاسبه شد.' : (res && res.message) || 'پاسخ‌های شما ثبت شد و در اختیار مرکز قرار گرفت.', res);
  }
  function doneView(d, msg, res) {
    S.phase = 'done'; stopLoops(); exitFs(); document.onkeydown = null;
    const sum = (d && d.summary) || (res && res.table) || [];
    const rows = sum.map((x) => ({ d: x.d, label: x.label || UI.DOM[x.d], T: x.T, band: x.band })).filter((x) => x && x.T != null);
    render('<div class="excard"><div class="center"><span class="tag ok">✓ ثبت شد</span></div>' +
      '<h1>پاسخ‌های شما ثبت شد</h1><p class="mini">' + UI.esc(msg) + '</p>' +
      '<div class="steps" style="margin-top:16px">' + ['کد دعوت', 'مشخصات', 'پاسخ‌ها', 'تحلیل'].map((x, i) => '<div class="done"><b>' + UI.fa(i + 1) + '</b><span>' + x + '</span></div>').join('') + '</div>' +
      (d && d.verdict ? '<div class="notice">بررسی اعتبار پاسخ‌ها: <b>' + UI.esc(d.verdict) + '</b></div>' : '') +
      (rows.length ? '<div style="margin-top:16px">' + rows.map((x) => {
        const b = BAND[x.band] || BAND.AV;
        return '<div class="row" style="gap:10px;margin:9px 0"><span style="min-width:120px;font-weight:700;font-size:.88rem">' + UI.esc(x.label) + '</span>' +
          '<span class="bar grow" style="height:11px"><i style="width:' + Math.max(2, Math.min(100, x.T)) + '%;background:' + b[1] + '"></i></span>' +
          '<b style="min-width:32px;color:' + b[1] + '">' + UI.fa(Math.round(x.T)) + '</b></div>';
      }).join('') + '</div>' : '') +
      '<div class="notice">' + (d && d.show_report
        ? 'گزارش کامل شما آماده است' + (d.report_code ? ' با کد اصالت <b>' + UI.esc(d.report_code) + '</b>.' : '.') + ' برای حفظ رازداری، نتیجه تفسیرشده را متخصص مرکز با شما گفت‌وگو می‌کند.'
        : 'تحلیل کامل، نقاط قوت و پیشنهادها پس از بازبینی متخصص توسط ' + UI.esc((S.info && S.info.center.name) || 'مرکز') + ' به شما تحویل می‌شود.') + '</div>' +
      (d && d.show_report && d.report_code ? '<a class="bigbtn ghost" target="_blank" href="/api/public/report/' + UI.esc(d.report_code) + '">مشاهده / چاپ گزارش</a>' : '') +
      '<a class="bigbtn go" href="/">پایان</a></div>');
  }

  /* ---------------- پایش ---------------- */
  function askFs() {
    if (S.fsAsked) return; S.fsAsked = true;
    const el = document.documentElement;
    const go = () => { if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().then(() => { const n = $('#fsn'); if (n) n.remove(); }).catch(() => { }); };
    go();
    document.addEventListener('click', go, { once: true });
    if (!document.fullscreenElement && !$('#fsn')) {
      const n = document.createElement('div'); n.className = 'notice'; n.id = 'fsn'; n.style.margin = '0';
      n.innerHTML = 'برای شروع آزمون باید تمام‌صفحه شوید؛ کلید <b>F11</b> را بزنید یا روی این صفحه کلیک کنید.';
      $('.exhead').after(n);
    }
  }
  function exitFs() { try { if (document.fullscreenElement) document.exitFullscreen(); } catch (e) { } }
  function startLoops() {
    clearInterval(S.tT); clearInterval(S.hT);
    if (S.deadline) {
      $('#timer').hidden = false;
      const tick = () => {
        const left = Math.max(0, Math.round((S.deadline - Date.now()) / 1000));
        $('#timer').textContent = UI.clock(left);
        $('#timer').classList.toggle('low', left < 300);
        if (left <= 300 && left > 296 && S.phase === 'quiz') note('۵ دقیقه تا پایان مهلت باقی مانده است.');
        if (left <= 0) { clearInterval(S.tT); autoEnd(); }
      };
      tick(); S.tT = setInterval(tick, 1000);
    }
    S.hT = setInterval(() => {
      UI.api('/api/client/heartbeat', { method: 'POST', body: { token: S.token }, silent: true }).then((h) => {
        if (h.status === 'voided') return block('این جلسه توسط مرکز متوقف شده است.');
        if (h.status === 'submitted') return finish('remote');
        if (h.left != null) S.deadline = Date.now() + h.left * 1000;
        if (h.asked != null) S.asked = Math.max(S.asked, h.asked);
      }).catch(() => { ping('offline', 'عدم پاسخ سرور به ضربان'); });
    }, 20000);
  }
  function stopLoops() { clearInterval(S.tT); clearInterval(S.hT); clearInterval(S.lT); }
  async function autoEnd() {
    try { const r = await UI.api('/api/client/finish', { method: 'POST', body: { token: S.token, reason: 'timeout' } }); return finish('timeout', r.result); }
    catch (e) { return finish('timeout'); }
  }

  document.addEventListener('visibilitychange', () => { if (document.hidden && S.phase === 'quiz') ping('tab_switch', 'پنهان شدن صفحه آزمون'); });
  window.addEventListener('blur', () => { if (S.phase === 'quiz') ping('focus_lost', 'خروج فوکوس از پنجره'); });
  window.addEventListener('online', () => { if (S.phase === 'quiz') ping('resume', 'بازگشت اتصال اینترنت'); });
  window.addEventListener('offline', () => { if (S.phase === 'quiz') ping('offline', 'قطع اینترنت'); });
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement) return;
    if (S.phase === 'quiz') { ping('fullscreen_exit', 'خروج از تمام‌صفحه'); if (S.item) drawQ({ percent: S.pct, asked: S.asked, estimate: S.est, remaining: null }); }
  });
  document.addEventListener('contextmenu', (e) => { if (S.phase === 'quiz') { e.preventDefault(); ping('context_menu', 'باز کردن منوی راست‌کلیک'); } });
  ['copy', 'cut'].forEach((t) => document.addEventListener(t, (e) => { if (S.phase === 'quiz') { e.preventDefault(); ping('copy_attempt', 'تلاش برای کپی متن سوال'); } }));
  document.addEventListener('keydown', (e) => {
    if (S.phase !== 'quiz') return;
    const k = e.key;
    if (k === 'F12' || (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].indexOf(k.toUpperCase()) >= 0) || (e.ctrlKey && k.toLowerCase() === 'u')) { e.preventDefault(); ping('devtools_shortcut', 'تلاش برای باز کردن ابزار توسعه‌دهنده'); }
    if (k === 'F5' || (e.ctrlKey && ['r', 'R'].indexOf(k) >= 0)) { e.preventDefault(); note('برای جلوگیری از دست رفتن ترتیب، تازه‌سازی در آزمون غیرفعال است.'); }
    if (k === 'Backspace' && e.target.tagName !== 'INPUT') { e.preventDefault(); ping('nav_attempt', 'تلاش برای بازگشت به عقب'); }
  });
  window.addEventListener('beforeunload', () => {
    if (S.phase === 'quiz' && S.token) {
      try {
        const b = new Blob([JSON.stringify({ token: S.token, type: 'heartbeat_lost', info: 'بسته/تغییر صفحه' })], { type: 'application/json' });
        navigator.sendBeacon && navigator.sendBeacon('/api/client/event', b);
      } catch (e) { void e; }
    }
  });

  boot();
})();
