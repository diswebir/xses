'use strict';
/** Installer wizard UI (self-contained: inline CSS+JS, no external assets). */

const config = require('../core/config');

const CSS = `
*{box-sizing:border-box}body{margin:0;font:14px/1.9 Vazirmatn,Tahoma,"Segoe UI",sans-serif;background:#0b1120;color:#0f172a;direction:rtl}
.wrap{max-width:900px;margin:0 auto;padding:28px 18px 80px}
.hero{background:linear-gradient(135deg,#4338ca,#0891b2);color:#fff;border-radius:18px;padding:26px 28px;display:flex;gap:18px;align-items:center;box-shadow:0 18px 40px rgba(8,15,40,.35)}
.hero .logo{width:56px;height:56px;border-radius:16px;background:rgba(255,255,255,.18);display:grid;place-items:center;font-size:26px;font-weight:800}
.hero h1{margin:0;font-size:22px}.hero p{margin:4px 0 0;opacity:.9;font-size:13px}
.steps{display:flex;gap:6px;margin:22px 0 6px;flex-wrap:wrap}
.step{flex:1;min-width:120px;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;font-size:12.5px;color:#64748b;display:flex;gap:8px;align-items:center}
.step b{width:22px;height:22px;border-radius:50%;background:#e2e8f0;color:#475569;display:grid;place-items:center;font-size:12px}
.step.on{border-color:#4338ca;color:#1e293b;box-shadow:0 4px 14px rgba(67,56,202,.14)}.step.on b{background:#4338ca;color:#fff}
.step.done b{background:#059669;color:#fff}.step.done{color:#0f172a}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:22px;margin-top:16px}
.card h2{margin:0 0 4px;font-size:17px}.card .sub{color:#64748b;margin:0 0 18px;font-size:13px}
label{display:block;font-weight:600;margin:12px 0 6px;font-size:13px}
input,select{width:100%;padding:11px 12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit;background:#fff;color:#0f172a}
input:focus,select:focus{outline:none;border-color:#4338ca;box-shadow:0 0 0 3px rgba(67,56,202,.14)}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}@media(max-width:640px){.grid2{grid-template-columns:1fr}}
button{font:inherit;border:0;border-radius:10px;padding:12px 20px;cursor:pointer;font-weight:700}
.btn{background:#4338ca;color:#fff}.btn:disabled{opacity:.5;cursor:not-allowed}
.btn.gh{background:#f1f5f9;color:#334155}
.row{display:flex;gap:10px;margin-top:18px;flex-wrap:wrap;align-items:center}
.chk{display:flex;gap:8px;align-items:center;font-weight:500;margin:12px 0}
.chk input{width:auto}
.log{background:#0b1120;color:#cbd5e1;border-radius:12px;padding:14px;font-family:ui-monospace,Menlo,monospace;font-size:12px;max-height:280px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap}
.log .ok{color:#4ade80}.log .warn{color:#fbbf24}.log .error{color:#f87171}.log .info{color:#93c5fd}
.ck{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;margin-bottom:8px}
.ck .i{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font-size:12px;flex:none;color:#fff}
.ck.ok .i{background:#059669}.ck.warn .i{background:#d97706}.ck.error .i{background:#dc2626}
.ck b{display:block;font-size:13px}.ck small{color:#64748b;display:block;font-size:12px}
.tip{background:#eef2ff;border:1px solid #c7d2fe;color:#3730a3;padding:12px 14px;border-radius:12px;font-size:12.7px;margin:14px 0}
.done{text-align:center;padding:30px 10px}.done .big{font-size:46px}.done h2{margin:10px 0 4px}
a{color:#4338ca}
.kv{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:13px;margin-top:10px}
.kv b{color:#64748b;font-weight:600}
code{background:#f1f5f9;padding:2px 6px;border-radius:6px;direction:ltr;display:inline-block;font-size:12px}
.bar{height:6px;background:#e2e8f0;border-radius:99px;overflow:hidden;margin:14px 0}.bar i{display:block;height:100%;background:linear-gradient(90deg,#4338ca,#0891b2);width:0;transition:width .4s}
`;

const STEPS = [
  { n: 1, t: 'بررسی پیش‌نیاز' },
  { n: 2, t: 'اتصال به MySQL' },
  { n: 3, t: 'تنظیمات سامانه' },
  { n: 4, t: 'ساخت پایگاه داده' },
  { n: 5, t: 'حساب مدیر و پایان' }
];

function wizard(ctx) {
  const o = (arguments[1] || {});
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>نصب ${config.app.name} — ویزارد راه‌اندازی</title>
<meta name="robots" content="noindex,nofollow">
<style>${CSS}</style></head><body>
<div class="wrap">
  <div class="hero">
    <div class="logo">X</div>
    <div><h1>راه‌اندازی ${config.app.name}</h1>
    <p>نصب خودکار روی cPanel — بدون SSH، بدون npm install. فقط ۵ مرحله.</p></div>
  </div>
  <div class="steps" id="steps"></div>
  <div class="bar"><i id="bar"></i></div>
  <div id="body"></div>
  <p style="color:#64748b;font-size:12px;margin-top:22px">این صفحه پس از تکمیل نصب قفل می‌شود. در صورت نیاز به اجرای مجدد مهاجرت، با حساب مدیر پلتفرم وارد شوید و از «تنظیمات ← مهاجرت» استفاده کنید.</p>
</div>
<script>${CLIENT_JS}</script>
</body></html>`;
}

function alreadyInstalled(ctx) {
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>نصب انجام شده</title>
<style>${CSS}</style></head><body><div class="wrap"><div class="card done">
<div class="big">🔒</div><h2>نصب قبلاً انجام شده است</h2>
<p>برای اجرای مجدد مهاجرت یا ساخت داده نمونه، ابتدا با حساب مدیر پلتفرم وارد شوید.</p>
<div class="row" style="justify-content:center">
<a class="btn" style="text-decoration:none;padding:12px 20px;border-radius:10px;color:#fff;background:#4338ca" href="/login">ورود به پنل</a>
<a style="padding:12px 20px;border-radius:10px;background:#f1f5f9;text-decoration:none;color:#334155;font-weight:700" href="/healthz">سلامت سامانه</a>
</div>
<div class="tip">اگر می‌خواهید نصب را از نو انجام دهید، فایل <code>config/install.lock</code> را از روی هاست حذف کنید و به این صفحه برگردید.</div>
</div></div></body></html>`;
}

function postInstallPage() {
  return `<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>نصب کامل شد</title>
<style>${CSS}</style></head><body><div class="wrap"><div class="card done">
<div class="big">✅</div><h2>نصب تکمیل شد</h2>
<p>حالا می‌توانید وارد پنل شوید. برای امنیت بیشتر، این فایل و پوشه <code>config/</code> را در دسترس وب نبینید.</p>
<div class="row" style="justify-content:center"><a class="btn" style="color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;background:#4338ca" href="/login">ورود</a></div>
</div></div></body></html>`;
}

const CLIENT_JS = `
var S={n:1,state:{database:false,app:false,schema:false,admin:false,locked:false}};
function el(h){var d=document.createElement('div');d.innerHTML=h;return d;}
function steps(){
  var h='';S.state=S.state||{};
  STEPS.forEach(function(st){
    var done=(st.n===1)||((st.n===2)&&S.state.database)||((st.n===3)&&S.state.app)||((st.n===4)&&S.state.schema)||((st.n===5)&&(S.state.admin||S.state.locked));
    h+='<div class="step '+(st.n===S.n?'on':'')+(done&&st.n<S.n?' done':'')+'"><b>'+(done&&st.n<S.n?'✓':st.n)+'</b><span>'+st.t+'</span></div>';
  });
  document.getElementById('steps').innerHTML=h;
  document.getElementById('bar').style.width=Math.round(((S.n-1)/4)*100)+'%';
}
var STEPS=${JSON.stringify(STEPS)};
function go(n){S.n=n;steps();render();}
function post(url,data){
  return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data||{}),credentials:'same-origin'}).then(function(r){
    return r.json().then(function(j){if(!r.ok)throw (j.error&&j.error)||('HTTP '+r.status);return j;},function(){throw 'پاسخ نامعتبر سرور ('+r.status+')';});
  });
}
function get(url){return fetch(url,{credentials:'same-origin'}).then(function(r){return r.json();});}
function logline(l){return '<div class="'+(l.t||'info')+'">'+(l.t==='ok'?'✓ ':l.t==='warn'?'! ':l.t==='error'?'× ':'· ')+(l.m||l)+'</div>';}
function render(){
  var b=document.getElementById('body');
  if(S.n===1)b.innerHTML=step1();
  if(S.n===2)b.innerHTML=step2();
  if(S.n===3)b.innerHTML=step3();
  if(S.n===4)b.innerHTML=step4();
  if(S.n===5)b.innerHTML=step5();
  if(S.n===1)check();
}
function card(t,s,inner){return '<div class="card"><h2>'+t+'</h2><p class="sub">'+s+'</p>'+inner+'</div>';}
function check(){
  document.getElementById('pf').innerHTML='<div class="ck"><div class="i">…</div><div><b>در حال بررسی…</b></div></div>';
  post('/install/preflight',{}).then(function(r){
    document.getElementById('pf').innerHTML=r.checks.map(function(c){
      return '<div class="ck '+c.level+'"><div class="i">'+(c.level==='ok'?'✓':c.level==='warn'?'!':'×')+'</div><div><b>'+c.key.replace(/_/g,' ')+'</b><small>'+(c.note||'')+(c.ok?'':'<br><span style="color:#b45309">رفع: '+c.fix+'</span>')+'</small></div></div>';
    }).join('')+(r.ok?'<div class="row"><button class="btn" onclick="go(2)">مرحله بعد ←</button></div>':'<div class="tip">موارد قرمز را حل کنید و دوباره بررسی کنید.</div>');
  }).catch(function(e){document.getElementById('pf').innerHTML='<div class="ck error"><div class="i">×</div><div><b>خطا</b><small>'+e+'</small></div></div>';});
}
function step1(){return card('مرحله ۱ — بررسی پیش‌نیاز','نسخه Node، مجوز نوشتن پوشه‌ها، وابستگی‌ها و وضعیت HTTPS.',
  '<div id="pf"><div class="ck"><div class="i">…</div><div><b>در حال بررسی…</b></div></div></div>');}
function step2(){return card('مرحله ۲ — اتصال به MySQL','اطلاعات را از cPanel ← MySQL Databases بردارید. نام دیتابیس معمولاً با نام کاربری هاست شروع می‌شود.',
 '<div class="grid2"><div><label>هاست (Host)</label><input id="db_host" value="localhost"></div>'+
 '<div><label>پورت</label><input id="db_port" value="3306"></div>'+
 '<div><label>نام کاربری دیتابیس</label><input id="db_user" placeholder="usrname_xses"></div>'+
 '<div><label>رمز دیتابیس</label><input id="db_pass" type="text" autocomplete="off"></div>'+
 '<div><label>نام دیتابیس</label><input id="db_name" placeholder="usrname_xses"></div>'+
 '<div><label>سایز استخر اتصال</label><select id="db_pool"><option value="4">۴ (هاست ضعیف)</option><option value="6" selected>۶ (پیش‌فرض)</option><option value="10">۱۰</option><option value="16">۱۶</option></select></div></div>'+
 '<label class="chk"><input type="checkbox" id="db_create"> اگر دیتابیس ساخته نشده، خودکار بساز (نیاز به مجوز CREATE)</label>'+
 '<label class="chk"><input type="checkbox" id="db_ssl"> اتصال با SSL</label>'+
 '<div class="row"><button class="btn" id="tbtn" onclick="testDb()">تست اتصال و ادامه</button><button class="btn gh" onclick="go(1)">بازگشت</button></div>'+
 '<div id="dblog" class="log" style="display:none"></div>');}
function testDb(){
  var d={host:v('db_host'),port:+v('db_port'),user:v('db_user'),password:v('db_pass'),database:v('db_name'),create_database:ck('db_create'),ssl:ck('db_ssl'),pool:+v('db_pool')};
  if(!d.host||!d.user||!d.database){alert('هاست، کاربر و نام دیتابیس را پر کنید.');return;}
  var btn=document.getElementById('tbtn');btn.disabled=true;btn.textContent='در حال تست…';
  var L=document.getElementById('dblog');L.style.display='block';L.innerHTML='<div class="info">… در حال اتصال</div>';
  post('/install/database',d).then(function(r){
    L.innerHTML=r.steps.map(logline).join('');btn.disabled=false;btn.textContent='تست اتصال و ادامه';
    if(r.ok){S.state.database=true;steps();setTimeout(function(){go(3);},700);}
  }).catch(function(e){L.innerHTML='<div class="error">'+e+'</div>';btn.disabled=false;btn.textContent='تست اتصال و ادامه';});
}
function step3(){var last=S.lastdb||{};return card('مرحله ۳ — تنظیمات سامانه','آدرس دقیق دامنه و نام برند. در این مرحله کلید رمزنگاری ۲۵۶بیتی به‌صورت تصادفی ساخته می‌شود.',
 '<div class="grid2"><div><label>نام پلتفرم (برند)</label><input id="a_name" value="${'XSES'}"></div>'+
 '<div><label>عنوان فارسی پنل</label><input id="a_title" value="سامانه آزمون‌های روان‌شناسی"></div>'+
 '<div><label>آدرس پایه (BaseUrl)</label><input id="a_url" placeholder="https://exam.example.com" dir="ltr"></div>'+
 '<div><label>منطقه زمانی</label><select id="a_tz"><option value="Asia/Tehran">تهران (Asia/Tehran)</option><option value="UTC">UTC</option></select></div>'+
 '<div><label>تلفن پشتیبانی</label><input id="a_phone" placeholder="021…"></div>'+
 '<div><label>ایمیل پشتیبانی</label><input id="a_email" placeholder="support@example.com"></div>'+
 '<div><label>ماندگاری داده (روز)</label><input id="a_ret" value="3650"></div>'+
 '<div><label>پورت اپلیکیشن (داخلی)</label><input id="a_port" value="3000"></div></div>'+
 '<div class="tip">آدرس پایه باید دقیقاً با همان دامنه‌ای یکی باشد که کاربر با آن وارد می‌شود (با https). این مقدار در QR کدها استفاده می‌شود.</div>'+
 '<div class="row"><button class="btn" onclick="saveApp()">ذخیره و ادامه</button><button class="btn gh" onclick="go(2)">بازگشت</button></div><div id="ap"></div>');}
function saveApp(){
  var d={name:v('a_name'),title:v('a_title'),baseUrl:v('a_url'),timezone:v('a_tz'),supportPhone:v('a_phone'),supportEmail:v('a_email'),retentionDays:+v('a_ret'),
    host:v('db_host')||'localhost',port:+(v('db_port')||3306),user:v('db_user')||'',password:v('db_pass')||'',database:v('db_name')||'',ssl:ck('db_ssl'),pool:+(v('db_pool')||6)};
  if(!d.baseUrl){alert('آدرس پایه را وارد کنید.');return;}
  if(!d.user||!d.database){alert('اطلاعات مرحله قبل را دوباره وارد کنید.');return;}
  post('/install/app',d).then(function(r){S.state.app=true;steps();document.getElementById('ap').innerHTML='<div class="ck ok"><div class="i">✓</div><div><b>فایل‌های پیکربندی نوشته شد</b><small>'+r.written.join(' ، ')+'</small></div></div>';setTimeout(function(){go(4);},600);})
  .catch(function(e){document.getElementById('ap').innerHTML='<div class="ck error"><div class="i">×</div><div>'+e+'</div></div>';});
}
function step4(){return card('مرحله ۴ — ساخت جداول و کاشت بانک سوال','حدود ۴۰ جدول ساخته و بانک ۲۹۵ سوالی نئو به‌همراه جداول هنجار و متن‌های تفسیر کاشت می‌شود. این عملیات تکرارشدنی است.',
 '<div class="row"><button class="btn" id="sbtn" onclick="runSchema()">اجرای نصب</button><button class="btn gh" onclick="go(3)">بازگشت</button></div>'+
 '<div id="slog" class="log" style="margin-top:16px;display:none"></div>');}
function runSchema(){
  var b=document.getElementById('sbtn');b.disabled=true;b.textContent='در حال اجرا…';
  var L=document.getElementById('slog');L.style.display='block';L.innerHTML='<div class="info">در حال ساخت ساختار…</div>';
  post('/install/schema',{}).then(function(r){
    L.innerHTML=r.log.map(logline).join('');
    if(r.ok){S.state.schema=true;steps();L.innerHTML+='<div class="ok">— پایان —</div>';b.textContent='اجرای مجدد (بی‌اثر)';b.disabled=false;setTimeout(function(){go(5);},800);}
    else{b.disabled=false;b.textContent='تلاش دوباره';}
  }).catch(function(e){L.innerHTML+='<div class="error">'+e+'</div>';b.disabled=false;});
}
function step5(){return card('مرحله ۵ — حساب مدیر پلتفرم و پایان','این حساب مراکز، بسته‌ها و بانک سوال را مدیریت می‌کند. رمز را در جای امن ذخیره کنید.',
 '<div class="grid2"><div><label>نام و نام خانوادگی</label><input id="ad_name"></div>'+
 '<div><label>نام کاربری</label><input id="ad_user" value="admin" dir="ltr"></div>'+
 '<div><label>ایمیل</label><input id="ad_email" dir="ltr"></div>'+
 '<div><label>رمز عبور (حداقل ۸، ترجیحاً ۱۲)</label><input id="ad_pass" type="text" autocomplete="new-password"></div></div>'+
 '<label class="chk"><input type="checkbox" id="ad_demo" checked> یک «مرکز نمونه» با یک مراجع آزمایشی ساخته شود</label>'+
 '<div class="row"><button class="btn" onclick="mkAdmin()">ساخت حساب</button><button class="btn gh" onclick="go(4)">بازگشت</button></div><div id="ad"></div>');}
function mkAdmin(){
  var d={name:v('ad_name'),username:v('ad_user'),email:v('ad_email'),password:v('ad_pass'),demo:ck('ad_demo')};
  if(!d.name||!d.email||!d.password){alert('همه فیلدها را پر کنید.');return;}
  post('/install/admin',d).then(function(r){
    S.state.admin=true;steps();
    document.getElementById('ad').innerHTML='<div class="ck ok"><div class="i">✓</div><div><b>حساب ساخته شد</b><small>حالا قفل نصب را فعال کنید.</small></div></div><div class="row"><button class="btn" onclick="finish()">قفل نصب و پایان</button></div>';
  }).catch(function(e){document.getElementById('ad').innerHTML='<div class="ck error"><div class="i">×</div><div>'+esc(e)+'</div></div>';});
}
function finish(){
  post('/install/finish',{}).then(function(r){
    document.getElementById('body').innerHTML=card('آماده است 🎉','پلتفرم نصب و قفل شد.',
      '<div class="kv"><b>ورود مدیر</b><span><a href="'+r.loginUrl+'">'+r.loginUrl+'</a></span>'+
      '<b> Cron </b><span dir="ltr">'+r.cronUrl+'?token=…</span></div>'+
      '<div class="tip"><b>دو کار باقی‌مانده:</b><br>۱) در cPanel ← Cron Jobs هر ۱۵ دقیقه دستور زیر را ثبت کنید:<br><code>*/15 * * * * curl -s "'+r.cronUrl+'?token=از-پنل-تنظیمات" &gt; /dev/null</code><br>۲) پوشه <code>config/</code> و فایل <code>install.html</code> را از دسترس وب خارج کنید (روی مسیرهای حساس RedirectMatch 404 از پیش تنظیم شده).</div>'+
      '<div class="row"><a class="btn" style="color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;background:#4338ca" href="'+r.loginUrl+'">ورود به پنل</a></div>');
    steps();
  }).catch(function(e){alert('خطا: '+e);});
}
function v(id){var x=document.getElementById(id);return x?String(x.value||'').trim():'';}
function ck(id){var x=document.getElementById(id);return !!(x&&x.checked);}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;');}
steps();render();
`;

module.exports = { wizard, alreadyInstalled, postInstallPage, CSS };
