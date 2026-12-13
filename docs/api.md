# قراردادهای HTTP داخلی

> این پلتفرم HTML-first است. نقطه‌های JSON فقط برای جریان آزمون و تست اتصال نصب وجود دارند. هیچ API عمومی مستندشده‌ای برای اشخاص ثالث وجود ندارد.

---

## قالب پاسخ JSON

همه پاسخ‌های JSON این ساختار را دارند:

```json
{ "ok": true, "data": { } }
```

```json
{ "ok": false, "error": { "message": "پیام فارسی", "code": "ERROR_CODE" } }
```

کدهای خطای رایج:

| کد | HTTP | معنی |
|---|---|---|
| `VALIDATION` | 422 | ورودی نامعتبر |
| `UNAUTHORIZED` | 401 | نشست معتبر نیست |
| `FORBIDDEN` | 403 | دسترسی به این منبع مجاز نیست |
| `CSRF` | 403 | توکن CSRF نامعتبر |
| `NOT_FOUND` | 404 | منبع وجود ندارد |
| `CONFLICT` | 409 | وضعیت با عمل سازگار نیست |
| `TOKEN_CONSUMED` | 409 | کارت آزمون قبلاً استفاده شده |
| `TOKEN_EXPIRED` | 409 | مهلت کارت گذشته |
| `BAD_STATE` | 409 | آزمون در وضعیت پاسخ‌دهی نیست |
| `DEADLINE` | 409 | مهلت آزمون تمام شده |
| `ORDER` | 409 | سوال خارج از ترتیب جلسه (پاسخ جدید باید دقیقاً «سوال بعدی» باشد) |
| `ANSWER_LOCKED` | 409 | پاسخ این سوال قبلاً ثبت شده و قابل تغییر نیست |
| `TOKEN_EXPIRED` | 409 | مهلت استفاده از کارت آزمون گذشته |
| `RATE_LIMIT` | 429 | نرخ درخواست زیاد |

---

## ۱. `GET /exam/:uuid/data`

سوال جاری را برمی‌گرداند. نیازمند کوکی `rs_guest` (فقط برای مراجع بدون حساب).

**۲۰۰ — سوال فعال:**
```json
{
  "ok": true,
  "data": {
    "done": false,
    "question": {
      "id": 187,
      "text": "شب‌ها ذهنم پر از فکر و خیال است و دیر خوابم می‌برد.",
      "kind": "likert"
    },
    "index": 12,
    "total": 138,
    "progress": 9,
    "deadlineAt": "2026-12-13 12:30:00",
    "remainingSec": 2140
  }
}
```

**۲۰۰ — آزمون تمام‌شده:**
```json
{ "ok": true, "data": { "done": true, "reason": "target_met", "reportUrl": "/exam/8ef.../report" } }
```

مقادیر ممکن `reason`: `target_met` · `max_items` · `no_more_items` · `completed` · `deadline`

---

## ۲. `POST /exam/:uuid/answer`

بدنه JSON:

```json
{ "question_id": 187, "value": 3, "reaction_ms": 1840 }
```

| فیلد | نوع | توضیح |
|---|---|---|
| `question_id` | int | شناسه سوالی که نمایش داده شد |
| `value` | int 0..4 | ۰ = کاملاً مخالفم … ۴ = کاملاً موافقم |
| `reaction_ms` | int? | زمان پاسخ به میلی‌ثانیه (اختیاری، برای تحلیل سرعت) |

**۲۰۰ — ادامه:**
```json
{ "ok": true, "data": { "done": false } }
```

**۲۰۰ — پایان:**
```json
{ "ok": true, "data": { "done": true, "reason": "target_met" } }
```

**قواعد پاسخ‌دهی (یک‌طرفه):**
- `question_id` باید برابر `data.question.id` پاسخ قبلی باشد؛ هر سوال دیگری `ORDER` می‌دهد.
- پاسخ ثبت‌شده قابل تغییر نیست ⇒ `ANSWER_LOCKED`.
- تکرار همان درخواست با همان `value` مجاز و بی‌اثر است (قطعی شبکه).

**خطاهای مهم:** `ORDER`، `ANSWER_LOCKED`، `BAD_STATE`، `DEADLINE`، `RATE_LIMIT`

> پاسخ تکراری به همان سوال، مقدار قبلی را به‌روزرسانی می‌کند (برای رفرش صفحه). این **تقلب** محسوب نمی‌شود چون نمره‌گذاری از آخرین مقدار استفاده می‌کند.

---

## ۳. `POST /exam/:uuid/event`

رویدادهای ضدتقلب. فهرست سفید:

```
focus_lost · focus_gain · visibility_hidden · visibility_visible
paste · copy · contextmenu · devtools_suspect · multi_tab
rapid_answer · cheat_block
```

بدنه: `{ "type": "visibility_hidden", "detail": "..." }`  
پاسخ: `{ "ok": true }` — این نقطه هرگز خطا نمی‌دهد (نباید جریان آزمون را قطع کند).

---

## ۴. `GET /exam/:uuid/report`

HTML است، نه JSON. اگر جلسه `completed` نباشد → هدایت به آزمون.  
نیازمند کوکی مهمان یا نشست مرکز.

---

## ۵. `POST /install/step2/test`

تست اتصال MySQL در ویزارد نصب.

بدنه فرم: `host, port, user, password, name`

**۲۰۰:**
```json
{ "ok": true, "info": { "version": "8.0.36", "database": "myuser_ravansanj", "charset": "utf8mb4" } }
```

**۴۰۰:**
```json
{ "ok": false, "error": "Access denied for user 'x'@'localhost' (using password: YES)" }
```

---

## ۶. مسیرهای صفحه (HTML)

| مسیر | دسترسی | توضیح |
|---|---|---|
| `/` | عمومی | لندینگ پلتفرم |
| `/login` | عمومی | ورود مدیر/مرکز |
| `/install/*` | فقط قبل از نصب | ویزارد |
| `/t/:code` | عمومی | لندینگ کارت آزمون |
| `/t/:code/start` | عمومی + CSRF | ثبت‌نام مراجع |
| `/exam/:uuid` | کوکی مهمان | پوسته آزمون |
| `/exam/:uuid/report` | کوکی مهمان | گزارش مراجع |
| `/admin/*` | سوپرادمین | پنل پلتفرم |
| `/center/*` | مرکز | پنل مرکز |
| `/healthz` | عمومی | وضعیت سرویس (`{ ok, time }`) |

---

## ۷. کوکی‌ها

| کوکی | دامنه | عمر | کاربرد |
|---|---|---|---|
| `rs.sid` | کل سایت | ۱۰ ساعت | نشست مدیر/مرکز (`httpOnly`, `sameSite=lax`) |
| `rs_guest` | `/exam` | ۱۲ ساعت | دسترسی مراجع به جلسه خودش؛ مقدار `<sessionId>:<token>` (`httpOnly`) |

`rs_guest` فقط هش توکن را در DB دارد؛ خود توکن هیچ‌جا ذخیره نمی‌شود.

---

## ۸. هدرهای امنیتی

روی همه پاسخ‌ها:

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
                         img-src 'self' data:; font-src 'self'; connect-src 'self';
                         frame-ancestors 'none'; base-uri 'self'; form-action 'self'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: same-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

> `camera=()` عمداً بسته است: اسکن QR با دوربین خود گوشی (اپ دوربین) انجام می‌شود، نه داخل صفحه. این کار هم ساده‌تر است و هم حریم خصوصی را حفظ می‌کند.
