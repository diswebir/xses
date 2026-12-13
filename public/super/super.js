/* رازی — پنل مدیر سامانه */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const V = {};
  let ME = null;

  V.nav = [
    ['dash', '◎', 'داشبورد'], ['centers', '⬢', 'مراکز'], ['packages', '▤', 'بسته‌ها'], ['users', '☖', 'کاربران پرسنل'],
    ['bank', '❖', 'آزمون‌ها و بانک سوال'], ['sessions', '⧗', 'جلسات و نتایج'], ['logs', '≡', 'گزارش رویدادها'], ['system', '⚙', 'عیب‌یابی سیستم'],
  ];

  // ---------- ورود ----------
  async function boot() {
    const me = await fetch('/api/auth/me', { credentials: 'same-origin' }).then((r) => r.json()).catch(() => ({ ok: false }));
    if (!me.auth || (me.user && me.user.role !== 'super_admin')) return showLogin(me.csrf);
    UI.setCsrf(me.csrf);
    ME = me.user;
    $('#login').hidden = true; $('#app').hidden = false;
    $('#who').textContent = ME.name;
    $('#nav').innerHTML = V.nav.map((n) => '<a data-v="' + n[0] + '"><i>' + n[1] + '</i>' + n[2] + '</a>').join('') +
      '<a data-v="logout"><i>⎋</i>خروج</a>';
    $('#nav').addEventListener('click', (e) => {
      const a = e.target.closest('a'); if (!a) return;
      if (a.dataset.v === 'logout') return logout();
      location.hash = a.dataset.v;
    });
    window.addEventListener('hashchange', route);
    route();
    try { const h = await UI.api('/api/health', { silent: true }); $('#ver').textContent = h.version; } catch (e) { }
  }
  function showLogin(csrf) {
    UI.setCsrf(csrf);
    $('#login').innerHTML = '<div class="authwrap"><form class="authbox" id="lf"><div class="row" style="gap:10px;margin-bottom:14px"><div class="mark">ر</div><div><b style="font-size:1.05rem">پنل مدیر سامانه</b><div class="mini">ورود مخصوص مدیر پلتفرم</div></div></div>' +
      '<div class="f"><div><label>نام کاربری</label><input id="u" autocomplete="username"></div><div><label>رمز عبور</label><input id="p" type="password" autocomplete="current-password"></div>' +
      '<button class="btn wide" id="go">ورود</button></div><div class="err" id="le"></div>' +
      '<p class="mini" style="margin-top:14px">اگر سامانه را تازه نصب کرده‌اید و هنوز حساب مدیر نساخته‌اید، به <a href="/install">ویزارد نصب</a> بروید.</p></form></div>';
    $('#lf').onsubmit = async (e) => {
      e.preventDefault(); $('#go').disabled = true;
      try {
        const r = await UI.api('/api/auth/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } });
        if (r.user.role !== 'super_admin') { $('#le').textContent = 'این حساب مدیر سامانه نیست. برای مراکز به /center بروید.'; $('#go').disabled = false; return; }
        localStorage.setItem('razi:me', JSON.stringify(r.user)); boot();
      } catch (err) { $('#le').textContent = err.message; $('#go').disabled = false; }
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

  // ---------- داشبورد ----------
  V.dash = async function () {
    $('#main').innerHTML = head('داشبورد پلتفرم', 'نمای کلی مراکز، مصرف و فعالیت') + '<div class="skel" style="height:120px"></div>';
    const d = await UI.api('/api/super/overview');
    const c = d.counts;
    $('#main').innerHTML = head('داشبورد پلتفرم', UI.jalaliNow(),
      '<div class="btnrow"><a class="btn ghost sm" href="#sessions">جلسات</a><button class="btn sm ghost" onclick="window.exportCsv()">خروجی CSV نتایج</button></div>') +
      '<div class="grid g4">' +
      stat('مراکز', c.centers, 'brand') + stat('کاربران', c.users, 'brand') + stat('جلسات آزمون', c.sessions, 'good') + stat('آیتم بانک', c.items, 'warn') +
      '</div>' +
      '<div class="grid g2" style="margin-top:16px">' +
      '<div class="card"><h3>مصرف بسته مراکز</h3>' + UI.table(['name', 'مرکز', '', (r) => '<b>' + UI.esc(r.name) + '</b>'], []) +
      '<div class="list">' + d.centers.map((x) => row2(x)).join('') + '</div></div>' +
      '<div class="card"><h3>آخرین رویدادها</h3><div class="list">' + d.logs.map((l) => '<div class="row"><span class="tag info">' + UI.esc(l.action) + '</span><span class="grow">' + UI.esc(l.actor_name || '—') + '</span><small>' + UI.esc(String(l.at).slice(5, 16)) + '</small></div>').join('') + '</div></div>' +
      '</div>';
  };
  function stat(k, v, tone) { return '<div class="stat tone-' + tone + '"><b>' + UI.fa(v || 0) + '</b><span>' + k + '</span></div>'; }
  function row2(x) {
    const p = Math.round((x.credits.used / Math.max(1, x.credits.total)) * 100);
    return '<div class="card" style="padding:12px 14px;margin:0"><div class="row"><b>' + UI.esc(x.name) + '</b><span class="sp grow"></span>' +
      (x.expired ? '<span class="tag bad">منقضی</span>' : '<span class="tag ok">فعال</span>') +
      '<span class="tag purple">' + UI.esc(x.package) + '</span></div>' +
      '<div class="row" style="margin-top:6px"><small>اعتبار آزمون</small><span class="bar grow"><i style="width:' + p + '%;background:' + (p > 90 ? '#dc2626' : '#1d4ed8') + '"></i></span><small>' + UI.fa(x.credits.used) + ' / ' + UI.fa(x.credits.total) + '</small></div>' +
      '<div class="row"><small>مراجعان</small><span class="bar grow"><i style="width:' + Math.min(100, x.clients.used / Math.max(1, x.clients.total) * 100) + '%;background:#0d9488"></i></span><small>' + UI.fa(x.clients.used) + ' / ' + UI.fa(x.clients.total) + '</small></div></div>';
  }
  window.exportCsv = async function () {
    const r = await fetch('/api/super/results.csv', { credentials: 'same-origin' });
    const t = await r.text(); UI.dl('razi-results.csv', t, 'text/csv;charset=utf-8'); UI.toast('فایل نتایج دانلود شد', 'good');
  };

  // ---------- مراکز ----------
  V.centers = async function () {
    const rows = (await UI.api('/api/super/centers')).rows;
    const pk = (await UI.api('/api/super/packages')).rows;
    const pn = (id) => { const p = pk.find((x) => x.id === id); return p ? p.name : '—'; };
    $('#main').innerHTML = head('مراکز', UI.fa(rows.length) + ' مرکز ثبت‌شده', '<button class="btn" id="nc">+ مرکز جدید</button>') +
      UI.table([['code', 'کد'], ['name', 'نام'], ['package_id', 'بسته', '', (r) => UI.esc(pn(r.package_id))],
        ['clients_used', 'مراجعان', 'num', (r) => UI.fa(r.clients_used)], ['submitted', 'آزمون انجام‌شده', 'num', (r) => UI.fa(r.submitted)],
        ['expires_at', 'انقضای اشتراک', '', (r) => UI.jalali(r.expires_at)],
        ['status', 'وضعیت', '', (r) => '<span class="tag ' + (r.status === 'active' ? 'ok' : 'bad') + '">' + (r.status === 'active' ? 'فعال' : r.status === 'suspended' ? 'معلق' : 'متوقف') + '</span>'],
        ['id', 'عملیات', '', (r) => '<div class="btnrow"><button class="btn sm dark" data-v="' + r.id + '">جزئیات</button><button class="btn sm ghost" data-e="' + r.id + '">ویرایش</button></div>']], rows,
        'هنوز مرکزی نساخته‌اید. روی «+ مرکز جدید» بزنید.') +
      '<p class="mini">با تغییر بسته، دسترسی آزمون‌ها و سقف‌ها بلافاصله تغییر می‌کند.</p>';
    $('#nc').onclick = () => editCenter(null, pk);
    $('#main').querySelectorAll('[data-v]').forEach((b) => b.onclick = () => openCenter(Number(b.dataset.v)));
    $('#main').querySelectorAll('[data-e]').forEach((b) => b.onclick = () => editCenter(rows.find((x) => x.id === Number(b.dataset.e)), pk));
  };

  async function editCenter(c, pk) {
    const m = UI.modal('<h3>' + (c ? 'ویرایش مرکز' : 'مرکز جدید') + '</h3><div class="f two">' +
      '<div><label>نام مرکز</label><input id="m_name" value="' + UI.esc(c ? c.name : '') + '"></div>' +
      '<div><label>کد (اختیاری)</label><input id="m_code" value="' + UI.esc(c ? c.code : '') + '"></div>' +
      '<div><label>شهر</label><input id="m_city" value="' + UI.esc(c ? c.city : '') + '"></div>' +
      '<div><label>تلفن</label><input id="m_phone" value="' + UI.esc(c ? c.phone : '') + '"></div>' +
      '<div><label>بسته</label><select id="m_pkg">' + pk.map((p) => '<option value="' + p.id + '"' + (c && c.package_id === p.id ? ' selected' : '') + '>' + UI.esc(p.name) + ' (' + UI.fa(p.max_assessments) + ' آزمون)</option>').join('') + '</select></div>' +
      '<div><label>تمدید (روز)</label><input id="m_ext" type="number" value="365"></div>' +
      '<div><label>مسئول فنی</label><input id="m_contact" value="' + UI.esc(c ? c.contact_name : '') + '"></div>' +
      '<div><label>آدرس</label><input id="m_addr" value="' + UI.esc(c ? c.address : '') + '"></div>' +
      '</div><div class="check" style="margin-top:10px"><input type="checkbox" id="m_strict" ' + (c && c.settings && c.settings.strict_anti_cheat !== false ? 'checked' : '') + '><label for="m_strict">حالت سخت‌گیرانه ضدتقلب (پیش‌فرض روشن)</label></div>' +
      '<div class="acts"><button class="btn" id="m_save">ذخیره</button><button class="btn ghost" id="m_cancel">انصراف</button></div>');
    m.el.querySelector('#m_cancel').onclick = m.close;
    m.el.querySelector('#m_save').onclick = async () => {
      const g = (i) => m.el.querySelector(i).value;
      const body = { name: g('#m_name'), code: g('#m_code'), city: g('#m_city'), phone: g('#m_phone'), address: g('#m_addr'), contact_name: g('#m_contact'), package_id: Number(g('#m_pkg')), extend_days: c ? Number(g('#m_ext')) || 0 : undefined };
      const settings = { strict_anti_cheat: m.el.querySelector('#m_strict').checked, require_fullscreen: true, default_form: 'adaptive', min_item_ms: 900, exam_minutes: 40, show_report_to_client: c && c.settings ? !!c.settings.show_report_to_client : false };
      try {
        if (c) { await UI.api('/api/super/centers/' + c.id, { method: 'PATCH', body: Object.assign(body, { settings }) }); UI.toast('مرکز به‌روزرسانی شد', 'good'); }
        else { await UI.api('/api/super/centers', { method: 'POST', body: Object.assign(body, { settings }) }); UI.toast('مرکز ساخته شد — حالا کاربر پرسنل بسازید', 'good'); }
        m.close(); V.centers();
      } catch (e) { UI.bad(e); }
    };
  }
  async function openCenter(id) {
    const d = await UI.api('/api/super/centers/' + id);
    const st = d.staff.length ? UI.table([['username', 'نام کاربری'], ['display_name', 'نام'], ['role', 'نقش'], ['last_login', 'آخرین ورود', '', (r) => r.last_login ? UI.esc(String(r.last_login).slice(0, 16)) : 'هرگز']], d.staff) : '<div class="empty">پرسنلی ندارد</div>';
    const ss = (d.sessions || []).length ? UI.table([['id', 'ID', 'num'], ['client_id', 'مراجع', 'num'], ['form_code', 'فرم'], ['status', 'وضعیت', '', (r) => UI.statusTag(r.status)], ['created_at', 'صدور', '', (r) => UI.esc(String(r.created_at).slice(5, 16))]], d.sessions) : '<div class="empty">جلسه‌ای ندارد</div>';
    const m = UI.modal('<h3>' + UI.esc(d.center.name) + ' <span class="tag purple">' + UI.esc(d.package ? d.package.name : '—') + '</span></h3>' +
      '<div class="grid g4">' + stat('اعتبار مصرف‌شده', d.credits.used, 'brand') + stat('باقی‌مانده', d.credits.remaining, 'good') + stat('مراجعان', d.clients.used, 'warn') + stat('کاربران پرسنل', d.staff.length, 'brand') + '</div>' +
      '<div class="card" style="margin-top:14px"><h4>پرسنل</h4>' + st + '</div>' +
      '<div class="card"><h4>آخرین جلسات</h4>' + ss + '</div>' +
      (d.expired ? '<div class="ghint" style="background:#fef2f2;border-color:#fecaca;color:#991b1b">⚠ اشتراک این مرکز منقضی شده است؛ صدور آزمون مسدود می‌شود.</div>' : '') +
      '<div class="acts"><button class="btn ghost" id="m_x">بستن</button></div>', { sticky: true });
    m.el.querySelector('#m_x').onclick = m.close;
  }

  // ---------- بسته‌ها ----------
  V.packages = async function () {
    const [pk, tx] = await Promise.all([UI.api('/api/super/packages'), UI.api('/api/super/tests')]);
    const forms = tx.rows.length ? tx.rows[0].forms : [];
    $('#main').innerHTML = head('بسته‌های اشتراک', 'تعریف دسترسی به آزمون/فرم و سقف‌ها', '<button class="btn" id="np">+ بسته جدید</button>') +
      '<div class="grid g3">' + pk.rows.map((p) => {
        const links = p.links || [];
        return '<div class="card"><div class="row"><h3 style="margin:0">' + UI.esc(p.name) + '</h3><span class="sp grow"></span><span class="tag purple">' + UI.esc(p.code) + '</span></div>' +
          '<div class="kv"><span>قیمت</span><b>' + UI.money(p.price) + '</b><span>مدت</span><b>' + UI.fa(p.duration_days) + ' روز</b><span>سقف مراجع</span><b>' + UI.fa(p.max_clients) + '</b><span>اعتبار آزمون</span><b>' + UI.fa(p.max_assessments) + '</b><span>کاربر</span><b>' + UI.fa(p.max_staff) + '</b><span>مراکز</span><b>' + UI.fa(p.centers) + '</b></div>' +
          '<div class="row" style="margin-top:8px">' + links.map((l) => '<span class="tag info">' + UI.esc(l.form_code) + '</span>').join('') + '</div>' +
          '<div class="btnrow" style="margin-top:10px"><button class="btn sm ghost" data-e="' + p.id + '">ویرایش</button></div></div>';
      }).join('') + '</div>';
    $('#np').onclick = () => editPkg(null, forms);
    $('#main').querySelectorAll('[data-e]').forEach((b) => b.onclick = () => editPkg(pk.rows.find((x) => x.id === Number(b.dataset.e)), forms));
  };
  function editPkg(p, forms) {
    const links = (p && p.links) || [];
    const m = UI.modal('<h3>' + (p ? 'ویرایش بسته' : 'بسته جدید') + '</h3><div class="f two">' +
      '<div><label>نام</label><input id="p_name" value="' + UI.esc(p ? p.name : '') + '"></div>' +
      '<div><label>کد</label><input id="p_code" value="' + UI.esc(p ? p.code : '') + '"></div>' +
      '<div><label>قیمت (ریال)</label><input id="p_price" type="number" value="' + (p ? p.price : 0) + '"></div>' +
      '<div><label>مدت (روز)</label><input id="p_days" type="number" value="' + (p ? p.duration_days : 365) + '"></div>' +
      '<div><label>سقف مراجع</label><input id="p_cl" type="number" value="' + (p ? p.max_clients : 100) + '"></div>' +
      '<div><label>اعتبار آزمون</label><input id="p_as" type="number" value="' + (p ? p.max_assessments : 200) + '"></div>' +
      '<div><label>سقف کاربر پرسنل</label><input id="p_st" type="number" value="' + (p ? p.max_staff : 2) + '"></div>' +
      '</div><h4>فرم‌های مجاز</h4><div class="grid g3">' +
      forms.map((f) => '<div class="check"><input type="checkbox" id="f_' + f.code + '" ' + (links.some((l) => l.form_code === f.code) ? 'checked' : '') + '><label for="f_' + f.code + '">' + UI.esc(f.name) + '</label></div>').join('') + '</div>' +
      '<div class="acts"><button class="btn" id="p_save">ذخیره</button><button class="btn ghost" id="p_x">انصراف</button></div>');
    m.el.querySelector('#p_x').onclick = m.close;
    m.el.querySelector('#p_save').onclick = async () => {
      const g = (i) => m.el.querySelector(i).value;
      const sel = forms.filter((f) => m.el.querySelector('#f_' + f.code).checked).map((f) => f.code);
      const body = { name: g('#p_name'), code: g('#p_code'), price: Number(g('#p_price')), duration_days: Number(g('#p_days')), max_clients: Number(g('#p_cl')), max_assessments: Number(g('#p_as')), max_staff: Number(g('#p_st')), tests: sel.length ? [{ test_id: _txId || 1, forms: sel }] : [] };
      try {
        if (p) await UI.api('/api/super/packages/' + p.id, { method: 'PATCH', body });
        else await UI.api('/api/super/packages', { method: 'POST', body });
        m.close(); UI.toast('بسته ذخیره شد', 'good'); V.packages();
      } catch (e) { UI.bad(e); }
    };
  }
  let _txId = null;

  // ---------- کاربران ----------
  V.users = async function () {
    const [us, cs] = await Promise.all([UI.api('/api/super/users'), UI.api('/api/super/centers')]);
    _txId = 1;
    $('#main').innerHTML = head('کاربران پرسنل', 'طبق سیاست این نسخه، فقط مدیر سامانه کاربر می‌سازد', '<button class="btn" id="nu">+ کاربر جدید</button>') +
      UI.table(['username', 'نام کاربری'], ['display_name', 'نام'], ['role', 'نقش', '', (r) => '<span class="tag ' + (r.role === 'super_admin' ? 'bad' : r.role === 'center_admin' ? 'purple' : 'info') + '">' + ({ super_admin: 'مدیر سامانه', center_admin: 'مدیر مرکز', staff: 'منشی/پرسنل' }[r.role]) + '</span>'],
        ['center_name', 'مرکز'], ['last_login', 'آخرین ورود', '', (r) => (r.last_login ? UI.esc(String(r.last_login).slice(0, 16)) : '—')],
        ['status', 'وضعیت', '', (r) => '<span class="tag ' + (r.status === 'active' ? 'ok' : 'bad') + '">' + (r.status === 'active' ? 'فعال' : 'غیرفعال') + '</span>'],
        ['id', 'عملیات', '', () => '']) +
      '<p class="mini">برای بازنشانی رمز یا تغییر وضعیت، روی ردیف کلیک کنید.</p>';
    const tbody = $('#main').querySelector('tbody');
    tbody.querySelectorAll('tr').forEach((tr, i) => {
      tr.style.cursor = 'pointer';
      tr.onclick = () => editUser(us.rows[i], cs.rows);
    });
    $('#nu').onclick = () => editUser(null, cs.rows);
  };
  function editUser(u, centers) {
    const m = UI.modal('<h3>' + (u ? 'ویرایش کاربر' : 'کاربر جدید') + '</h3><div class="f two">' +
      '<div><label>نام کاربری</label><input id="u_u" value="' + UI.esc(u ? u.username : '') + '" ' + (u ? 'disabled' : '') + '></div>' +
      '<div><label>نام نمایشی</label><input id="u_n" value="' + UI.esc(u ? u.display_name : '') + '"></div>' +
      '<div><label>نقش</label><select id="u_r">' + ['staff', 'center_admin', 'super_admin'].map((r) => '<option value="' + r + '"' + (u && u.role === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></div>' +
      '<div><label>مرکز</label><select id="u_c"><option value="">— (مدیر سامانه)</option>' + centers.map((c) => '<option value="' + c.id + '"' + (u && u.center_id === c.id ? ' selected' : '') + '>' + UI.esc(c.name) + '</option>').join('') + '</select></div>' +
      '<div><label>' + (u ? 'رمز جدید (اختیاری)' : 'رمز عبور') + '</label><input id="u_p" type="text" placeholder="حداقل ۱۲ کاراکتر"></div>' +
      '<div><label>موبایل</label><input id="u_ph" value="' + UI.esc(u ? u.phone : '') + '"></div></div>' +
      '<div class="check" style="margin-top:10px"><input type="checkbox" id="u_on" ' + (!u || u.status === 'active' ? 'checked' : '') + '><label for="u_on">حساب فعال باشد</label></div>' +
      '<div class="acts"><button class="btn" id="u_s">ذخیره</button>' + (u ? '<button class="btn danger" id="u_d">' + (u.status === 'active' ? 'غیرفعال‌سازی' : 'فعال‌سازی') + '</button>' : '') + '<button class="btn ghost" id="u_x">انصراف</button></div>');
    m.el.querySelector('#u_x').onclick = m.close;
    m.el.querySelector('#u_s').onclick = async () => {
      const g = (i) => m.el.querySelector(i).value;
      const body = { username: g('#u_u'), display_name: g('#u_n'), role: g('#u_r'), center_id: g('#u_c') ? Number(g('#u_c')) : null, phone: g('#u_ph'), status: m.el.querySelector('#u_on').checked ? 'active' : 'disabled' };
      if (g('#u_p')) body.new_password = g('#u_p');
      try {
        if (u) await UI.api('/api/super/users/' + u.id, { method: 'PATCH', body: { display_name: body.display_name, role: body.role, center_id: body.center_id, phone: body.phone, status: body.status, new_password: body.new_password } });
        else { if (body.new_password) body.password = body.new_password; const out = await UI.api('/api/super/users', { method: 'POST', body }); UI.toast(out.generated_password ? 'رمز ساخته‌شده: ' + out.generated_password : 'کاربر ساخته شد', 'good', 12000); }
        m.close(); V.users();
      } catch (e) { UI.bad(e); }
    };
    const del = m.el.querySelector('#u_d');
    if (del) del.onclick = async () => { try { await UI.api('/api/super/users/' + u.id, { method: 'PATCH', body: { status: u.status === 'active' ? 'disabled' : 'active' } }); m.close(); V.users(); } catch (e) { UI.bad(e); } };
  }
  function randomPass() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#'; let s = ''; for (let i = 0; i < 14; i++) s += A[Math.floor(Math.random() * A.length)]; return s; }

  // ---------- بانک سوال ----------
  V.bank = async function () {
    const tx = (await UI.api('/api/super/tests')).rows;
    const t = tx[0]; _txId = t ? t.id : 1;
    if (!t) { $('#main').innerHTML = head('بانک سوال') + '<div class="empty">آزمونی وجود ندارد. ویزارد نصب را دوباره اجرا کنید.</div>'; return; }
    const items = (await UI.api('/api/super/tests/' + t.id + '/items')).rows;
    const dom = ['N', 'E', 'O', 'A', 'C'];
    $('#main').innerHTML = head(t.title, t.subtitle, '<div class="btnrow"><button class="btn ghost sm" id="tpl">دانلود قالب CSV</button><a class="btn ghost sm" href="/api/super/results.csv">خروجی نتایج</a><button class="btn sm" id="imp">ایمپورت بانک</button></div>') +
      '<div class="grid g4">' + dom.map((d) => '<div class="stat tone-brand"><b>' + UI.fa(t.per_domain[d] || 0) + '</b><span>' + UI.DOM[d] + ' — آیتم در بانک</span></div>').join('') +
      '<div class="stat tone-good"><b>' + UI.fa(items.filter((i) => i.kind === 'attention').length) + '</b><span>سوال سنجش دقت</span></div>' +
      '<div class="stat tone-warn"><b>' + UI.fa(items.filter((i) => i.kind === 'validity_sd').length) + '</b><span>آیتم دروغ‌سنج</span></div>' +
      '<div class="stat"><b>' + UI.fa(items.filter((i) => i.pair_id).length) + '</b><span>آیتم جفت‌شده (ناهمخوانی)</span></div></div>' +
      '<div class="card"><h3>فرم‌های تعریف‌شده</h3>' + UI.table(['code', 'کد'], ['name', 'نام'], ['mode', 'حالت', '', (r) => '<span class="tag ' + (r.mode === 'adaptive' ? 'info' : '') + '">' + (r.mode === 'adaptive' ? 'تطبیقی' : 'ثابت') + '</span>'],
        ['params', 'پارامترها', '', (r) => '<code>' + UI.esc(JSON.stringify(r.params)) + '</code>'], t.forms) + '</div>' +
      '<div class="card"><h3>فیلتر آیتم‌ها</h3><div class="row">' +
      '<select id="fd"><option value="">همه دامنه‌ها</option>' + dom.map((d) => '<option value="' + d + '">' + UI.DOM[d] + '</option>').join('') + '</select>' +
      '<select id="fk"><option value="">همه انواع</option><option value="normal">معمولی</option><option value="attention">سنجش دقت</option><option value="validity_sd">دروغ‌سنج</option></select>' +
      '<input id="fq" placeholder="جست‌وجوی متن…" style="max-width:240px"><span class="sp grow"></span><span class="mini" id="fc"></span></div>' +
      '<div id="itbl"></div></div>';
    const draw = () => {
      const d = $('#fd').value, k = $('#fk').value, q = $('#fq').value.trim();
      const rows = items.filter((i) => (!d || i.domain === d) && (!k || i.kind === k) && (!q || String(i.text).includes(q)));
      $('#fc').textContent = UI.fa(rows.length) + ' آیتم';
      $('#itbl').innerHTML = UI.table(['code', 'کد'], ['domain', 'دامنه', 'num'], ['facet', 'خرده', 'num'], ['text', 'متن سوال', '', (r) => UI.esc(r.text) + (r.hint ? ' <small>(' + UI.esc(r.hint) + ')</small>' : '')],
        ['reverse', 'کلید', '', (r) => r.reverse ? '<span class="tag warn">معکوس</span>' : '<span class="tag">مستقیم</span>'],
        ['a', 'a', 'num', (r) => UI.fa(r.a)], ['b', 'b', 'num', (r) => UI.fa(r.b)],
        ['source', 'منبع', '', (r) => '<span class="tag ' + (r.source === 'ipip_marker' ? 'info' : r.source === 'licensed' ? 'purple' : '') + '">' + UI.esc(r.source) + '</span>'],
        ['id', '', '', (r) => '<button class="btn sm ghost" data-i="' + r.id + '">ویرایش</button>'], rows, 'موردی با این فیلتر نیست');
      $('#itbl').querySelectorAll('[data-i]').forEach((b) => b.onclick = () => editItem(items.find((x) => x.id === Number(b.dataset.i))));
    };
    ['fd', 'fk', 'fq'].forEach((i) => { $('#' + i).oninput = draw; });
    draw();
    $('#tpl').onclick = async () => { const r = await fetch('/api/super/tests/' + t.id + '/template', { credentials: 'same-origin' }); UI.dl('items-template.csv', await r.text(), 'text/csv;charset=utf-8'); };
    $('#imp').onclick = () => importItems(t.id);
  };
  function editItem(i) {
    const m = UI.modal('<h3>ویرایش آیتم ' + UI.esc(i.code) + '</h3>' +
      '<label>متن سوال</label><textarea id="i_t">' + UI.esc(i.text) + '</textarea>' +
      '<div class="f two" style="margin-top:10px"><div><label>زیرتیتر/مثال</label><input id="i_h" value="' + UI.esc(i.hint || '') + '"></div>' +
      '<div><label>تفکیک a</label><input id="i_a" type="number" step="0.01" value="' + i.a + '"></div>' +
      '<div><label>سختی b</label><input id="i_b" type="number" step="0.01" value="' + i.b + '"></div>' +
      '<div><label>وضعیت</label><select id="i_s"><option value="active"' + (i.status === 'active' ? ' selected' : '') + '>فعال</option><option value="retired"' + (i.status === 'retired' ? ' selected' : '') + '>بایگانی</option></select></div></div>' +
      '<div class="check" style="margin-top:8px"><input type="checkbox" id="i_r" ' + (i.reverse ? 'checked' : '') + '><label for="i_r">کلید معکوس (پاسخ موافق، نمره را کم می‌کند)</label></div>' +
      '<div class="acts"><button class="btn" id="i_s2">ذخیره</button><button class="btn ghost" id="i_x">بستن</button></div>');
    m.el.querySelector('#i_x').onclick = m.close;
    m.el.querySelector('#i_s2').onclick = async () => {
      const g = (x) => m.el.querySelector(x).value;
      try {
        await UI.api('/api/super/items/' + i.id, { method: 'PATCH', body: { text: g('#i_t'), hint: g('#i_h'), a: Number(g('#i_a')), b: Number(g('#i_b')), status: g('#i_s'), reverse: m.el.querySelector('#i_r').checked } });
        m.close(); UI.toast('ذخیره شد. کش بانک پاک می‌شود.', 'good'); V.bank();
      } catch (e) { UI.bad(e); }
    };
  }
  function importItems(testId) {
    const m = UI.modal('<h3>ایمپورت بانک سوال</h3><p class="mini">فایل CSV با ستون‌های <code>code,domain,facet,text,hint,reverse,a,b,source,kind,pair_id</code> یا آرایه JSON.</p>' +
      '<div class="f"><div><label>حالت</label><select id="im_m"><option value="append">افزودن به بانک موجود</option><option value="replace-domain">جایگزینی دامنه‌های موجود</option></select></div>' +
      '<div><label>فایل</label><input type="file" id="im_f" accept=".csv,.json,.txt"></div>' +
      '<div><label>یا چسباندن متن</label><textarea id="im_t" placeholder="code,domain,facet,text&#10;X01,N,N1,متن سوال"></textarea></div></div>' +
      '<div class="acts"><button class="btn" id="im_go">اجرای ایمپورت</button><button class="btn ghost" id="im_x">انصراف</button></div>');
    m.el.querySelector('#im_x').onclick = m.close;
    m.el.querySelector('#im_go').onclick = async () => {
      let text = m.el.querySelector('#im_t').value;
      const f = m.el.querySelector('#im_f').files[0];
      if (f) text = await f.text();
      if (!text.trim()) return UI.toast('فایل یا متن را وارد کنید', 'warn');
      const mode = m.el.querySelector('#im_m').value;
      try {
        let body;
        if (text.trim().startsWith('[')) body = { mode, items: JSON.parse(text) };
        else body = { mode, csv: text };
        const r = await UI.api('/api/super/tests/' + testId + '/items/import', { method: 'POST', body });
        m.close(); UI.toast('افزوده شد: ' + UI.fa(r.added) + '، به‌روزرسانی: ' + UI.fa(r.skipped) + '، کل: ' + UI.fa(r.total), 'good', 6000);
        V.bank();
      } catch (e) { UI.bad(e); }
    };
  }

  // ---------- جلسات ----------
  V.sessions = async function () {
    const cs = (await UI.api('/api/super/centers')).rows;
    $('#main').innerHTML = head('جلسات و نتایج', 'نظارت بر همه مراکز', '') +
      '<div class="card"><div class="row"><select id="sc"><option value="">همه مراکز</option>' + cs.map((c) => '<option value="' + c.id + '">' + UI.esc(c.name) + '</option>').join('') + '</select>' +
      '<select id="ss"><option value="">همه وضعیت‌ها</option>' + Object.keys(UI.STATUS).map((s) => '<option value="' + s + '">' + UI.STATUS[s][1] + '</option>').join('') + '</select>' +
      '<button class="btn ghost sm" id="sref">بروزرسانی</button></div><div id="srows"></div></div>';
    const load = async () => {
      const q = [];
      if ($('#sc').value) q.push('center_id=' + $('#sc').value);
      if ($('#ss').value) q.push('status=' + $('#ss').value);
      const d = await UI.api('/api/super/sessions' + (q.length ? '?' + q.join('&') : ''));
      $('#srows').innerHTML = UI.table(['id', 'ID', 'num'], ['created_at', 'تاریخ', '', (r) => UI.jalali(String(r.created_at).slice(0, 10))],
        ['center_id', 'مرکز', '', (r) => UI.esc((cs.find((c) => c.id === r.center_id) || {}).name || r.center_id)],
        ['client_id', 'مراجع', 'num'], ['form_code', 'فرم'], ['status', 'وضعیت', '', (r) => UI.statusTag(r.status)],
        ['validity', 'اعتبار', '', (r) => { const v = r.validity || {}; return v.verdict ? '<span class="tag ' + (v.verdict === 'ok' ? 'ok' : v.verdict === 'caution' ? 'warn' : 'bad') + '">' + UI.esc(v.verdict_label || v.verdict) + '</span>' : '—'; }],
        ['client_name', 'نام مراجع', '', (r) => UI.esc(r.client_name || '—')],
        ['asked', 'سوالات', 'num', (r) => UI.fa((r.asked || []).length)],
        ['id', '', '', (r) => (r.status === 'submitted' ? '<a class="btn sm ghost" href="/api/super/sessions/' + r.id + '/report" target="_blank">گزارش</a>' : '—')]) +
        '<p class="mini">نمایش ' + UI.fa(d.rows.length) + ' ردیف آخر.</p>';

    };
    $('#sref').onclick = load; $('#sc').onchange = load; $('#ss').onchange = load;
    load();
  };

  // ---------- لاگ ----------
  V.logs = async function () {
    const d = await UI.api('/api/super/logs');
    $('#main').innerHTML = head('گزارش رویدادهای مدیریتی', 'هر تغییر داده برای ممیزی ثبت می‌شود') +
      UI.table(['at', 'زمان', '', (r) => UI.esc(String(r.at).slice(0, 16))], ['actor_name', 'کاربر'], ['actor_role', 'نقش'], ['action', 'کنش', '', (r) => '<span class="tag info">' + UI.esc(r.action) + '</span>'],
        ['entity', 'موجودیت'], ['entity_id', 'شناسه'], ['meta', 'جزئیات', '', (r) => '<code>' + UI.esc(JSON.stringify(r.meta || {}).slice(0, 90)) + '</code>'], );
  };

  // ---------- عیب‌یابی ----------
  V.system = async function () {
    const d = await UI.api('/api/super/system/diagnose');
    const q = await UI.api('/api/super/items/quality').catch(() => null);
    $('#main').innerHTML = head('عیب‌یابی سیستم', 'وضعیت اجرا، دیتابیس، محتوا و امنیت') +
      '<div class="grid g2">' +
      '<div class="card"><h3>اجرا</h3><div class="kv"><span>Node.js</span><b>' + UI.esc(d.runtime.node) + '</b><span>OS</span><b>' + UI.esc(d.runtime.platform + ' / ' + d.runtime.arch) + '</b><span>حافظه درگیر</span><b>' + UI.fa(d.runtime.memory_mb) + ' MB</b><span>مدت کار</span><b>' + UI.fa(d.runtime.uptime_sec) + ' ثانیه</b><span>ساعت سرور (UTC)</span><b>' + UI.esc(d.clock.server_utc) + '</b><span>درایر</span><b>' + UI.esc(d.app.driver) + '</b></div></div>' +
      '<div class="card"><h3>دیتابیس</h3><div class="kv"><span>اتصال</span><b>' + (d.database.reachable ? '✓ برقرار' : '✗ ' + UI.esc(d.database.error || '')) + '</b><span>نسخه</span><b>' + UI.esc(d.database.version || '—') + '</b><span>میزبان</span><b>' + UI.esc(String(d.database.host)) + '</b><span>نام</span><b>' + UI.esc(String(d.database.name)) + '</b><span>پیشوند</span><b>' + UI.esc(String(d.database.prefix)) + '</b><span>پوشه data</span><b>' + (d.filesystem.writable ? '✓ قابل نوشتن' : '✗ فقط‌خواندنی') + '</b></div></div>' +
      '<div class="card"><h3>محتوا</h3><div class="kv"><span>آزمون‌ها</span><b>' + UI.fa(d.content.tests) + '</b><span>فرم‌ها</span><b>' + UI.fa(d.content.forms) + '</b><span>آیتم‌ها</span><b>' + UI.fa(d.content.items) + '</b><span>کنترل کیفیت بانک</span><b>' + (q ? UI.fa(q.count) + ' هشدار نگارشی' : '—') + '</b></div></div>' +
      '<div class="card"><h3>امنیت</h3><div class="kv"><span>طول JWT secret</span><b>' + UI.fa(d.security.jwt_secret_len) + '</b><span>سکوت ضعیف</span><b>' + (d.security.weak_secret ? '⚠ کوتاه است' : '✓ مناسب') + '</b><span>کوکی امن</span><b>' + (d.security.secure_cookies ? '✓ Secure' : '— (فقط در HTTPS تنظیم شود)') + '</b><span>کد ملی</span><b>هش‌شده ذخیره می‌شود</b><span>IP/UserAgent</span><b>هش‌شده</b></div>' +
      '<div class="btnrow" style="margin-top:10px"><button class="btn ghost sm" onclick="window.print()">چاپ این صفحه</button></div></div></div>' +
      (q && q.count ? '<div class="card"><h3>هشدارهای نگارشی بانک (برای بازبینی متخصص)</h3>' + UI.table(['code', 'کد'], ['rule', 'قاعده'], ['text', 'متن']) + '</div>' : '');
    if (q && q.count) {
      const tb = $('#main').querySelector('tbody');
      tb.innerHTML = q.issues.slice(0, 40).map((x) => '<tr><td>' + UI.esc(x.code) + '</td><td><span class="tag warn">' + UI.esc(x.rule) + '</span></td><td>' + UI.esc(x.text) + '</td></tr>').join('');
    }
  };

  boot();
})();
