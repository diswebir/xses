/* رازی — پنل مرکز (منشی / روان‌شناس) */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const V = {};
  let OVER = null;

  const NAV = [
    ['dash', '◎', 'کارگاه'], ['clients', '☖', 'مراجعان'], ['sessions', '⧗', 'صدور و پیگیری'], ['live', '◉', 'مانیتورینگ زنده'], ['reports', '▤', 'گزارش‌ها'], ['help', '❔', 'راهنما'],
  ];

  async function boot() {
    const me = await fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!me.auth) return showLogin(me.csrf);
    UI.setCsrf(me.csrf);
    if (me.user.role === 'super_admin' && !me.user.center_id) {
      // مدیر سامانه می‌تواند با پارامتر center_id وارد پنل مرکز شود
      const q = new URLSearchParams(location.search);
      if (!q.get('center_id')) return void (location.href = '/super/');
    }
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = me.user.name;
    $('#nav').innerHTML = NAV.map((n) => '<a data-v="' + n[0] + '"><i>' + n[1] + '</i>' + n[2] + '</a>').join('') + '<a data-v="logout"><i>⎋</i>خروج</a>';
    $('#nav').addEventListener('click', (e) => {
      const a = e.target.closest('a'); if (!a) return;
      if (a.dataset.v === 'logout') return logout();
      location.hash = a.dataset.v;
    });
    await refresh();
    window.addEventListener('hashchange', route); route();
  }
  async function refresh() {
    try {
      OVER = await UI.api('/api/center/overview');
      $('#cname').textContent = OVER.center.name;
      $('#pname').textContent = OVER.package ? OVER.package.name : 'بدون بسته';
      const pct = Math.round((OVER.credits.used / Math.max(1, OVER.credits.total)) * 100);
      $('#credits').innerHTML = 'اعتبار: <b>' + UI.fa(OVER.credits.remaining) + '</b> از ' + UI.fa(OVER.credits.total) + ' (' + UI.fa(pct) + '٪ مصرف)';
      if (OVER.expired) UI.toast('اشتراک مرکز به پایان رسیده؛ برای تمدید با مدیر سامانه تماس بگیرید.', 'bad', 9000);
    } catch (e) { UI.bad(e); }
  }
  function showLogin(csrf) {
    UI.setCsrf(csrf);
    $('#login').innerHTML = '<div class="authwrap"><form class="authbox" id="lf"><div class="row" style="gap:10px;margin-bottom:14px"><div class="mark">ر</div><div><b style="font-size:1.05rem">پنل مرکز</b><div class="mini">ورود منشی و پرسنل</div></div></div>' +
      '<div class="f"><div><label>نام کاربری</label><input id="u"></div><div><label>رمز عبور</label><input id="p" type="password"></div><button class="btn wide" id="go">ورود</button></div><div class="err" id="le"></div>' +
      '<p class="mini" style="margin-top:14px">حساب پرسنل را مدیر سامانه می‌سازد. اگر تازه نصب کرده‌اید، حساب نمونه <code>center1</code> در مرحله نصب ساخته می‌شود.</p></form></div>';
    $('#lf').onsubmit = async (e) => {
      e.preventDefault(); $('#go').disabled = true;
      try { const r = await UI.api('/api/auth/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } }); if (r.user.must_change) UI.toast('رمز خود را از بخش پروفایل تغییر دهید', 'warn', 7000); boot(); }
      catch (err) { $('#le').textContent = err.message; $('#go').disabled = false; }
    };
  }
  async function logout() { try { await UI.api('/api/auth/logout', { method: 'POST' }); } catch (e) { } location.reload(); }
  UI.on401 = () => { $('#app').hidden = true; showLogin(); };

  function route() {
    const v = (location.hash || '#dash').slice(1);
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
    (V[v] || V.dash)();
  }
  function head(t, sub, acts) { return '<div class="top"><div><h1>' + t + '</h1>' + (sub ? '<div class="mini">' + sub + '</div>' : '') + '</div><span class="sp"></span>' + (acts || '') + '</div>'; }

  // ---------- کارگاه ----------
  V.dash = async function () {
    await refresh();
    if (!OVER) return;
    const c = OVER.credits, cl = OVER.stats.clients, cq = OVER.clients_count;
    const low = c.total && c.remaining / c.total < 0.12;
    $('#main').innerHTML = head('کارگاه ' + OVER.center.name, 'امروز ' + UI.jalaliNow(),
      '<div class="btnrow"><button class="btn" id="quick">+ مراجع و صدور آزمون</button><a class="btn ghost" href="#reports">گزارش‌ها</a></div>') +
      (OVER.expired || !OVER.package ? '<div class="card" style="border-color:#fecaca;background:#fef2f2">⚠ ' + UI.esc(OVER.reason || 'بسته‌ای فعال نیست') + '</div>' : '') +
      (low ? '<div class="card" style="border-color:#fde68a;background:#fffbeb">مصرف اعتبار از ' + UI.fa(88) + '٪ گذشته است (' + UI.fa(c.used) + ' از ' + UI.fa(c.total) + ').</div>' : '') +
      '<div class="grid g4">' + st('اعتبار باقی‌مانده', c.remaining, 'brand', 'از ' + UI.fa(c.total)) + st('مراجعان فعال', cl, 'good', 'سقف ' + UI.fa(cq.total || 0)) +
      st('آزمون این هفته', OVER.stats.week, 'warn', '۷ روز اخیر') + st('جلسات در جریان', OVER.live.length, 'brand', 'QR صادرشده') + '</div>' +
      '<div class="grid g2" style="margin-top:16px">' +
      '<div class="card"><h3>صدور سریع</h3><p class="mini">مراجع را انتخاب کنید، QR روی نمایشگر/کاغذ به او نشان داده می‌شود.</p>' +
      (OVER && OVER.live.length ? '<div class="tw"><table class="t"><thead><tr><th>مراجع</th><th>فرم</th><th>وضعیت</th><th></th></tr></thead><tbody>' +
        OVER.live.slice(0, 6).map((x) => '<tr><td>' + UI.esc(x.client_name) + '</td><td>' + UI.esc(x.form_code) + '</td><td>' + UI.statusTag(x.status) + '</td><td><button class="btn sm ghost" data-t="' + x.token + '">QR</button></td></tr>').join('') + '</tbody></table></div>' : '<div class="empty">جلسه در جریانی نیست</div>') + '</div>' +
      '<div class="card"><h3>آخرین نتایج</h3>' + (OVER.recent.length ? OVER.recent.slice(0, 5).map((r) =>
        '<div class="row" style="padding:7px 0;border-bottom:1px solid #f1f5f9"><b style="min-width:130px">' + UI.esc(r.client_name) + '</b>' +
        (r.T || []).map((t) => '<span class="tag" style="color:' + (UI.BAND[t.band] || {}).c + '">' + UI.DOM[t.d] + ' ' + UI.fa(Math.round(t.T)) + '</span>').join('') +
        '<span class="sp grow"></span>' + (r.status === 'submitted' ? '<a class="btn sm ghost" href="/api/center/sessions/' + r.id + '/report" target="_blank">مشاهده گزارش</a>' : UI.statusTag(r.status)) + '</div>').join('') : '<div class="empty">هنوز نتیجه‌ای نیست</div>') + '</div>' +
      '</div>';
    $('#quick').onclick = () => quickFlow();
    $('#main').querySelectorAll('[data-t]').forEach((b) => b.onclick = () => showQr(b.dataset.t, null));
    $('#main').querySelectorAll('[data-gen]').forEach((b) => b.onclick = async () => {
      try { const r = await UI.api('/api/center/sessions/' + b.dataset.gen + '/report.json'); window.open('/api/center/sessions/' + b.dataset.gen + '/report', '_blank'); UI.toast('گزارش صادر شد: ' + r.code, 'good'); } catch (e) { UI.bad(e); }
    });
  };
  function st(k, v, tone, sub) { return '<div class="stat tone-' + tone + '"><b>' + UI.fa(v || 0) + '</b><span>' + k + '</span><div class="mini">' + (sub || '') + '</div></div>'; }

  // ---------- مراجعان ----------
  V.clients = async function () {
    const d = await UI.api('/api/center/clients');
    $('#main').innerHTML = head('مراجعان', UI.fa(d.rows.length) + ' پرونده (داده‌های این مرکز از سایر مراکز جدا است)',
      '<div class="btnrow"><input id="q" placeholder="جست‌وجو…" style="max-width:200px"><button class="btn" id="nc">+ مراجع جدید</button></div>') +
      UI.table([['code', 'کد'], ['first_name', 'نام', '', (r) => '<b>' + UI.esc((r.first_name || '') + ' ' + (r.last_name || '')) + '</b>'],
        ['gender', 'جنس', '', (r) => ({ m: 'مرد', f: 'زن', x: '—' }[r.gender])],
        ['age', 'سن', 'num', (r) => UI.fa(r.age)], ['jalali', 'تاریخ تولد', '', (r) => UI.jalali(r.dob) === '—' ? '—' : UI.fa(r.jalali)],
        ['nid', 'کد ملی', '', (r) => (r.national_id_last4 ? '*****' + UI.esc(r.national_id_last4) : '—')],
        ['phone', 'تماس'], ['done', 'آزمون', 'num', (r) => UI.fa(r.done)],
        ['id', 'عملیات', '', (r) => '<div class="btnrow"><button class="btn sm" data-iss="' + r.id + '">صدور QR</button><button class="btn sm ghost" data-h="0">تاریخچه</button></div>']],
      d.rows, 'هنوز مراجعی ثبت نکرده‌اید.') +
      '<p class="mini">سقف مراجعان بسته: ' + UI.fa(OVER.clients_count.total || 0) + ' — مصرف‌شده ' + UI.fa(OVER.clients_count.used) + '. با تکمیل سقف، ثبت مراجع جدید مسدود می‌شود.</p>';
    const rows = d.rows;
    $('#nc').onclick = () => editClient(null);
    $('#q').oninput = (e) => { const v = e.target.value.trim(); $('#main').querySelectorAll('tbody tr').forEach((tr, i) => { const x = rows[i]; tr.hidden = v && !((x.first_name + ' ' + x.last_name + (x.code) + (x.phone || '')).indexOf(v) >= 0); }); };
    $('#main').querySelectorAll('[data-iss]').forEach((b, i) => b.onclick = () => issueModal(rows[i]));
    $('#main').querySelectorAll('[data-h]').forEach((b, i) => b.onclick = () => history(rows[i]));
  };
  function editClient(c, after) {
    const m = UI.modal('<h3>' + (c ? 'ویرایش مراجع' : 'مراجع جدید') + '</h3><div class="f two">' +
      '<div><label>نام</label><input id="c_f" value="' + UI.esc(c ? c.first_name : '') + '"></div>' +
      '<div><label>نام خانوادگی</label><input id="c_l" value="' + UI.esc(c ? c.last_name : '') + '"></div>' +
      '<div><label>کد ملی (اختیاری)</label><input id="c_n" value="' + UI.esc(c ? (c.national_id_last4 ? '••••' + c.national_id_last4 : '') : '') + '" placeholder="۱۰ رقم"></div>' +
      '<div><label>تاریخ تولد (شمسی)</label><input id="c_d" placeholder="1370/05/12" value=""><div class="hint">برای محاسبه سن و تطبیق هویت</div></div>' +
      '<div><label>جنسیت</label><select id="c_g"><option value="f">زن</option><option value="m">مرد</option><option value="x">نامشخص</option></select></div>' +
      '<div><label>موبایل</label><input id="c_p" value="' + UI.esc(c ? c.phone : '') + '"></div>' +
      '<div><label>ارجاع‌دهنده</label><input id="c_r" value="' + UI.esc(c ? c.referrer : '') + '"></div>' +
      '<div><label>یادداشت</label><input id="c_x" value="' + UI.esc(c ? c.note : '') + '"></div>' +
      '</div><div class="acts"><button class="btn" id="c_s">ذخیره</button><button class="btn ghost" id="c_x2">انصراف</button></div>');
    m.el.querySelector('#c_x2').onclick = m.close;
    m.el.querySelector('#c_s').onclick = async () => {
      const g = (x) => m.el.querySelector(x).value.trim();
      const body = { first_name: g('#c_f'), last_name: g('#c_l'), national_id: g('#c_n').replace(/[••]/g, '') || '', jalali_dob: g('#c_d'), gender: g('#c_g'), phone: g('#c_p'), referrer: g('#c_r'), note: g('#c_x') };
      try {
        if (c) { delete body.national_id; await UI.api('/api/center/clients/' + c.id, { method: 'PATCH', body }); UI.toast('پرونده به‌روز شد', 'good'); }
        else { const r = await UI.api('/api/center/clients', { method: 'POST', body }); UI.toast('مراجع ثبت شد', 'good'); if (after) after(r.id); }
        m.close(); V.clients();
      } catch (e) { UI.bad(e); }
    };
  }
  async function history(c) {
    const d = await UI.api('/api/center/clients/' + c.id);
    const m = UI.modal('<h3>' + UI.esc((c.first_name || '') + ' ' + (c.last_name || '')) + ' <span class="tag">' + UI.esc(c.code) + '</span></h3>' +
      '<div class="kv"><span>سن</span><b>' + UI.fa(d.client.age || '—') + '</b><span>تاریخ تولد</span><b>' + UI.fa(d.client.jalali || '—') + '</b><span>یادداشت</span><b>' + UI.esc(d.client.note || '—') + '</b></div>' +
      '<h4>سابقه آزمون‌ها</h4>' + UI.table([['id', 'ID', 'num'], ['form_code', 'فرم'], ['status', 'وضعیت', '', (r) => UI.statusTag(r.status)], ['items', 'سوالات', 'num', (r) => UI.fa(r.items)],
        ['T', 'نمرات T', '', (r) => (r.T || []).map((t) => '<b style="margin-inline-end:6px">' + t.d + UI.fa(Math.round(t.T)) + '</b>').join('') || '—'],
        ['verdict', 'اعتبار', '', (r) => verdictTag(r.verdict)],
        ['report_code', 'گزارش', '', (r) => r.report_code ? '<a class="btn sm ghost" target="_blank" href="/api/center/sessions/' + r.id + '/report">' + UI.esc(r.report_code) + '</a>' : '—']], d.sessions, 'سابقه‌ای ندارد') +
      '<div class="acts"><button class="btn" id="h_iss">صدور آزمون جدید</button><button class="btn ghost" id="h_x">بستن</button></div>', { sticky: true });
    m.el.querySelector('#h_x').onclick = m.close;
    m.el.querySelector('#h_iss').onclick = () => { m.close(); issueModal(c); };
  }
  function verdictTag(v) { return !v ? '—' : '<span class="tag ' + (v === 'ok' ? 'ok' : v === 'caution' ? 'warn' : 'bad') + '">' + ({ ok: 'قابل اتکا', caution: 'با احتیاط', invalid: 'نامعتبر' }[v]) + '</span>'; }

  // ---------- صدور QR ----------
  async function quickFlow() {
    const r = await UI.prompt('مراجع جدید', [
      { key: 'first_name', label: 'نام' }, { key: 'last_name', label: 'نام خانوادگی' },
      { key: 'jalali_dob', label: 'تاریخ تولد (شمسی)', ph: '1370/05/12' },
      { key: 'gender', label: 'جنسیت', type: 'select', options: [{ v: 'f', t: 'زن' }, { v: 'm', t: 'مرد' }] },
    ]);
    if (!r) return;
    try {
      const c = await UI.api('/api/center/clients', { method: 'POST', body: r });
      issueModal({ id: c.id, first_name: r.first_name, last_name: r.last_name });
    } catch (e) { UI.bad(e); }
  }
  function issueModal(client) {
    const forms = OVER.forms || [];
    const m = UI.modal('<h3>صدور آزمون برای ' + UI.esc((client.first_name || '') + ' ' + (client.last_name || '')) + '</h3>' +
      '<div class="f two">' +
      '<div><label>فرم آزمون</label><select id="i_f">' + forms.map((f) => '<option value="' + f.test_id + '|' + f.code + '">' + UI.esc(f.test_title) + ' — ' + UI.esc(f.name) + (f.est ? ' (~' + UI.fa(f.est) + ' سوال)' : '') + '</option>').join('') + '</select></div>' +
      '<div><label>اعتبار QR (دقیقه)</label><input id="i_ttl" type="number" value="45"></div>' +
      '<div><label>زمان مجاز آزمون (دقیقه)</label><input id="i_min" type="number" value="40"></div>' +
      '<div class="check" style="align-self:end"><input type="checkbox" id="i_pin" checked><label for="i_pin">کد ۴ رقمی (جلوگیری از جایگزینی فرد)</label></div>' +
      '<div class="check" style="align-self:end"><input type="checkbox" id="i_strict" checked><label for="i_strict">تطبیق سخت هویت با پرونده</label></div>' +
      '</div><div class="acts"><button class="btn" id="i_go">ساخت QR</button><button class="btn ghost" id="i_x">انصراف</button></div>');
    m.el.querySelector('#i_x').onclick = m.close;
    m.el.querySelector('#i_go').onclick = async () => {
      const v = m.el.querySelector('#i_f').value.split('|');
      try {
        const r = await UI.api('/api/center/sessions/issue', { method: 'POST', body: { client_id: client.id, test_id: Number(v[0]), form_code: v[1], ttl_minutes: Number(m.el.querySelector('#i_ttl').value), generate_pin: m.el.querySelector('#i_pin').checked, strict_identity: m.el.querySelector('#i_strict').checked } });
        m.close();
        showQr(r.token, r, client);
      } catch (e) { UI.bad(e); }
    };
  }
  function showQr(token, r, client) {
    const url = location.origin + '/e/' + token;
    const m = UI.modal('<h3>QR آزمون ' + (client ? '— ' + UI.esc(client.first_name + ' ' + client.last_name) : '') + '</h3>' +
      '<div class="qrbox" id="qr"></div>' +
      (r && r.pin ? '<div class="center"><div class="mini">کد ورود مراجع</div><div class="pin">' + UI.fa(r.pin) + '</div></div>' : '') +
      '<div class="notice">QR را به دستگاه مراجع نشان دهید. این کد <b>تک‌مصرف</b> و <b>محدود در زمان</b> است و هیچ اطلاعات شخصی در خود QR ذخیره نشده.</div>' +
      '<div class="row"><code class="grow" style="font-size:.72rem;word-break:break-all">' + url + '</code><button class="btn sm ghost" id="cp">کپی لینک</button></div>' +
      '<div class="acts"><button class="btn" id="pr">چاپ QR</button><button class="btn ghost" id="cl">بستن</button></div>');
    if (r && r.qr_svg) { m.el.querySelector('#qr').innerHTML = r.qr_svg; }
    else {
      const id = r ? r.id : null;
      if (id) fetch('/api/center/sessions/' + id + '/qr', { credentials: 'same-origin' }).then((x) => x.json()).then((d) => { m.el.querySelector('#qr').innerHTML = d.qr_svg || ''; }).catch(() => { m.el.querySelector('#qr').textContent = token; });
      else m.el.querySelector('#qr').textContent = token;
    }
    m.el.querySelector('#cl').onclick = m.close;
    m.el.querySelector('#cp').onclick = () => { navigator.clipboard.writeText(url); UI.toast('لینک کپی شد', 'good'); };
    m.el.querySelector('#pr').onclick = () => {
      const w = window.open('', '_blank', 'width=420,height=560');
      w.document.write('<html dir="rtl"><head><style>body{font-family:Tahoma;text-align:center;padding:20px}h2{font-size:15px}.pin{font-size:34px;letter-spacing:8px;color:#1d4ed8}</style></head><body><h2>' + UI.esc((OVER.center.name || '')) + '</h2>' + m.el.querySelector('#qr').innerHTML + (r && r.pin ? '<div class="pin">' + UI.fa(r.pin) + '</div>' : '') + '<p>کد: ' + token + '<br>' + url + '</p><script>window.print()</' + 'script></body></html>');
      w.document.close();
    };
  }

  // ---------- جلسات ----------
  V.sessions = async function () {
    const d = await UI.api('/api/center/sessions');
    $('#main').innerHTML = head('صدور و پیگیری', UI.fa(d.rows.length) + ' جلسه', '<a class="btn ghost" href="#clients">مراجعان</a>') +
      '<div class="card"><div class="row"><select id="f_st"><option value="">همه وضعیت‌ها</option>' + Object.keys(UI.STATUS).map((s) => '<option value="' + s + '">' + UI.STATUS[s][1] + '</option>').join('') + '</select><span class="sp grow"></span><span class="mini" id="f_c"></span></div>' +
      UI.table([['id', 'ID', 'num'], ['client_name', 'مراجع'], ['form_code', 'فرم'], ['status', 'وضعیت', '', (r) => UI.statusTag(r.status)],
        ['created_at', 'صدور', '', (r) => UI.esc(String(r.created_at).slice(5, 16))],
        ['items', 'سوالات', 'num', (r) => UI.fa(r.items)],
        ['expires_at', 'انقضای QR', '', (r) => (r.expires_at ? UI.esc(String(r.expires_at).slice(5, 16)) : '—')],
        ['verdict', 'اعتبار', '', (r) => verdictTag(r.verdict)],
        ['id', 'عملیات', '', (r) => '<div class="btnrow">' + (r.status === 'submitted' ? '<a class="btn sm" target="_blank" href="/api/center/sessions/' + r.id + '/report">گزارش</a>' : '<button class="btn sm ghost" data-q="' + r.token + '">QR</button>') + '<button class="btn sm dark" data-d="' + r.id + '">جزئیات</button>' + (['submitted', 'voided'].includes(r.status) ? '' : '<button class="btn sm danger" data-v="' + r.id + '">ابطال</button>') + '</div>']], d.rows, 'جلسه‌ای وجود ندارد') + '</div>';
    const rows = d.rows;
    $('#main').querySelectorAll('[data-q]').forEach((b) => b.onclick = () => showQr(b.dataset.q, null));
    $('#main').querySelectorAll('[data-d]').forEach((b) => b.onclick = () => detail(Number(b.dataset.d)));
    $('#main').querySelectorAll('[data-v]').forEach((b) => b.onclick = async () => {
      const r = await UI.prompt('ابطال جلسه', [{ key: 'reason', label: 'دلیل (در ممیز ثبت می‌شود)', ph: 'مثلاً تقلب / شرکت فرد دیگر' }]);
      if (!r) return;
      try { await UI.api('/api/center/sessions/' + b.dataset.v + '/void', { method: 'POST', body: r }); UI.toast('جلسه باطل شد و اعتبار آزاد گردید', 'good'); V.sessions(); } catch (e) { UI.bad(e); }
    });
    $('#f_st').onchange = (e) => { const v = e.target.value; $('#main').querySelectorAll('tbody tr').forEach((tr, i) => { tr.hidden = v && rows[i].status !== v; }); };
  };
  async function detail(id) {
    const d = await UI.api('/api/center/sessions/' + id);
    const s = d.session;
    const ev = d.events.length ? UI.table([['at', 'زمان', '', (r) => UI.esc(String(r.at).slice(11, 19))], ['title', 'رویداد'], ['level', 'سطح', '', (r) => '<span class="tag ' + (r.level === 'critical' ? 'bad' : r.level === 'warn' ? 'warn' : '') + '">' + UI.esc(r.level) + '</span>'], ['detail', 'جزئیات', '', (r) => UI.esc((r.detail || {}).info || '')]], d.events) : '<div class="empty">رویدادی ثبت نشده</div>';
    const an = UI.table([['at', '#', 'num'], ['code', 'کد'], ['d', 'دامنه', 'num'], ['f', 'خرده', 'num'], ['option', 'پاسخ'], ['e', 'نمره', 'num', (r) => UI.fa(r.e)], ['rt', 'زمان (ms)', 'num', (r) => UI.fa(r.rt)], ['kind', 'نوع']], d.answers.slice(0, 200), '—');
    const m = UI.modal('<h3>جلسه ' + UI.fa(s.id) + ' ' + UI.statusTag(s.status) + '</h3>' +
      '<div class="kv"><span>مراجع</span><b>' + UI.esc((d.client ? d.client.first_name + ' ' + d.client.last_name : (s.enroll || {}).name || '—')) + '</b><span>فرم</span><b>' + UI.esc(s.form_code) + '</b>' +
      '<span>شروع</span><b>' + UI.esc(String(s.started_at || '—').slice(5, 16)) + '</b><span>پایان</span><b>' + UI.esc(String(s.submitted_at || '—').slice(5, 16)) + '</b>' +
      '<span>سوالات</span><b>' + UI.fa(d.answers.length) + '</b><span>نمرات</span><b>' + (s.scores && s.scores.domains ? Object.keys(s.scores.domains).map((k) => k + ':' + UI.fa(Math.round(s.scores.domains[k].T)) + '(±' + UI.fa(s.scores.domains[k].se_t) + ')').join(' ') : '—') + '</b>' +
      '<span>اعتبار</span><b>' + (s.validity ? UI.esc(s.validity.verdict_label) + ' (score ' + UI.fa(s.validity.score) + ')' : '—') + '</b>' + (s.void_reason ? '<span>ابطال</span><b>' + UI.esc(s.void_reason) + '</b>' : '') + '</div>' +
      (s.validity && s.validity.reasons && s.validity.reasons.length ? '<div class="card" style="background:#fffbeb;border-color:#fde68a"><b>دلایل اعتبار:</b><ul>' + s.validity.reasons.map((x) => '<li>' + UI.esc(x) + '</li>').join('') + '</ul></div>' : '') +
      '<div class="tabs" style="margin-top:14px"><button class="on" data-x="ev">رویدادهای پایش (' + UI.fa(d.events.length) + ')</button><button data-x="an">پاسخ‌ها</button><button data-x="sc">ردپای موتور</button></div><div id="tx">' + ev + '</div>' +
      '<div class="acts">' + (s.status === 'submitted' ? '<a class="btn" target="_blank" href="/api/center/sessions/' + s.id + '/report">گزارش کامل</a><button class="btn ghost" data-j="' + s.id + '">دانلود JSON</button>' : '') + '<button class="btn ghost" id="m_x">بستن</button></div>', { sticky: true });
    m.el.querySelector('#m_x').onclick = m.close;
    const gj = m.el.querySelector('[data-j]');
    if (gj) gj.onclick = async () => { const r = await UI.api('/api/center/sessions/' + s.id + '/report.json'); UI.dl('report-' + r.code + '.json', JSON.stringify(r.payload, null, 2)); };
    m.el.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => {
      m.el.querySelectorAll('.tabs button').forEach((x) => x.classList.remove('on')); b.classList.add('on');
      m.el.querySelector('#tx').innerHTML = b.dataset.x === 'ev' ? ev : b.dataset.x === 'an' ? an : '<pre style="white-space:pre-wrap;font-size:.72rem;direction:ltr;text-align:left">' + UI.esc(JSON.stringify((s.engine_trace || []).slice(-60), null, 1)) + '</pre>';
    });
  }

  // ---------- مانیتورینگ زنده ----------
  V.live = async function () {
    const draw = async () => {
      const d = await UI.api('/api/center/live');
      $('#main').innerHTML = head('مانیتورینگ زنده', 'به‌روزرسانی خودکار هر ۵ ثانیه', '<button class="btn ghost sm" id="rf">همین حالا</button>') +
        (d.sessions.length ? '<div class="grid g2">' + d.sessions.map((x) =>
          '<div class="card"><div class="row"><b>' + UI.esc(x.client_name) + '</b>' + UI.statusTag(x.status) + '<span class="sp grow"></span><small>' + UI.fa(x.items) + ' سوال</small>' +
          '<button class="btn sm ghost" data-t="' + x.token + '">QR</button><button class="btn sm dark" data-d="' + x.id + '">جزئیات</button></div>' +
          (x.domain_se && x.domain_se.length ? '<div style="margin-top:8px">' + x.domain_se.map((y) => '<div class="row" style="gap:6px"><span style="width:78px;font-size:.8rem">' + UI.DOM[y.d] + '</span><span class="bar grow"><i style="width:' + Math.min(100, (y.n / (OVER ? 20 : 20)) * 100) + '%;background:' + (y.done ? '#15803d' : '#1d4ed8') + '"></i></span><small>' + UI.fa(y.n) + ' سوال · دقت ' + UI.fa(y.se) + '</small></div>').join('') + '</div>' : '<p class="mini">هنوز شروع نشده — پس از اسکن QR و ورود مراجع، پیشرفت اینجا ظاهر می‌شود.</p>') +
          '</div>').join('') + '</div>' : '<div class="card"><div class="empty">هیچ جلسه فعالی نیست. از بخش صدور، QR بسازید.</div></div>') +
        '<div class="card"><h3>رویدادهای یک ساعت اخیر</h3>' + UI.table([['at', 'زمان', '', (r) => UI.esc(String(r.at).slice(11, 19))], ['type', 'رویداد', '', (r) => UI.esc(r.title || r.type)], ['level', 'سطح', '', (r) => '<span class="tag ' + (r.level === 'critical' ? 'bad' : r.level === 'warn' ? 'warn' : '') + '">' + UI.esc(r.level) + '</span>'], ['session_id', 'جلسه', 'num']], d.events, 'رویدادی نیست') + '</div>';
      $('#main').querySelectorAll('[data-t]').forEach((b) => b.onclick = () => showQr(b.dataset.t, null));
      $('#main').querySelectorAll('[data-d]').forEach((b) => b.onclick = () => detail(Number(b.dataset.d)));
      $('#rf').onclick = draw;
    };
    await draw();
    clearInterval(window.__liveT);
    if ((location.hash || '#live') === '#live') window.__liveT = setInterval(() => { if ((location.hash || '#live') === '#live') draw(); else clearInterval(window.__liveT); }, 5000);
  };

  // ---------- گزارش‌ها ----------
  V.reports = async function () {
    const d = await UI.api('/api/center/sessions?status=submitted');
    $('#main').innerHTML = head('گزارش‌ها و نتایج', 'تحلیل نهایی + مستندات پروکتورینگ', '') +
      UI.table([['id', 'ID', 'num'], ['client_name', 'مراجع'], ['form_code', 'فرم'], ['submitted_at', 'تاریخ', '', (r) => UI.jalali(String(r.submitted_at || '').slice(0, 10))],
        ['T', 'پروفایل پنج‌عاملی', '', (r) => (r.T || []).map((t) => '<span class="tag" style="color:' + ((UI.BAND[t.band] || {}).c) + '">' + UI.DOM[t.d] + ' ' + UI.fa(Math.round(t.T)) + '</span>').join('')],
        ['verdict', 'اعتبار', '', (r) => verdictTag(r.verdict)],
        ['items', 'سوالات', 'num', (r) => UI.fa(r.items)],
        ['id', 'خروجی', '', (r) => '<div class="btnrow"><a class="btn sm" target="_blank" href="/api/center/sessions/' + r.id + '/report">چاپ/PDF</a><button class="btn sm ghost" data-d="' + r.id + '">جزئیات</button></div>']], d.rows, 'هنوز نتیجه‌ای ثبت نشده.') +
      '<p class="mini">برای ذخیره PDF در مرورگر: چاپ ← «ذخیره به‌عنوان PDF» (قطر A4، راست‌به‌چپ)؛ استایل چاپ آماده شده است.</p>';
    $('#main').querySelectorAll('[data-d]').forEach((b) => b.onclick = () => detail(Number(b.dataset.d)));
  };

  // ---------- راهنما ----------
  V.help = function () {
    $('#main').innerHTML = head('راهنمای مرکز', '') + '<div class="grid g2">' +
      '<div class="card"><h3>چرخه کار</h3><ol><li>مراجع را ثبت کنید (نام، کد ملی، تولد).</li><li>روی «صدور QR» بزنید و فرم را انتخاب کنید.</li><li>QR را با گوشی یا چاپ به مراجع نشان دهید؛ کد ۴ رقمی را هم بدهید.</li><li>مراجع ثبت‌نام کرده و آزمون را در حالت تمام‌صفحه می‌دهد.</li><li>در «مانیتورینگ زنده» وضعیت را ببینید.</li><li>پس از پایان، در «گزارش‌ها» تحلیل کامل را ببینید یا چاپ کنید.</li></ol></div>' +
      '<div class="card"><h3>نکات ضدتقلب</h3><ul class="tick"><li>QR تک‌مصرف و محدود در زمان است؛ پس از اسکن، به همان دستگاه قفل می‌شود.</li><li>کد ۴ رقمی از ورود فرد دیگر جلوگیری می‌کند.</li><li>خروج از تمام‌صفحه، تغییر تب، تلاش برای کپی، پاسخ‌های سریع غیرطبیعی و سوال‌های سنجش دقت ثبت می‌شوند.</li><li>در صورت تخلف، جلسه را با دلیل باطل کنید؛ اعتبار آزاد می‌شود و می‌توانید QR جدید بدهید.</li></ul></div>' +
      '<div class="card"><h3>درباره نمرات</h3><p>T-Score با میانگین ۵۰ و انحراف معیار ۱۰ گزارش می‌شود و بازه اطمینان ۹۵٪ هم نمایش داده می‌شود. اگر خرده‌مقیاس علامت * داشت، دقت کافی نیست و در سطح دامنه تفسیر کنید.</p><p class="mini">هنجارها نسخه موقت است؛ برای کاربرد بالینی، بازهنجاریابی روی نمونه محلی توصیه می‌شود.</p></div>' +
      '<div class="card"><h3>حریم خصوصی</h3><p>کد ملی کامل ذخیره نمی‌شود (فقط هش و ۴ رقم آخر). برای حذف کامل پرونده یک مراجع، از مدیر سامانه بخواهید یا دکمه حذف را بزنید (جلسات و گزارش‌ها هم پاک می‌شود).</p></div></div>';
  };

  boot();
})();
