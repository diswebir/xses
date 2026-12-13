# پلن جامع پلتفرم SaaS آزمون‌های روان‌شناسی (کد پروژه: XSES)

> نسخه: 1.0 — تاریخ: 2026-12-13
> وضعیت: پلن نهایی MVP + نقشه راه v2
> مخاطب: مالک محصول، تیم فنی، روان‌سنج، تیم پشتیبانی هاست

---

## ۰. خلاصه اجرایی

XSES یک پلتفرم **چندمستأجیره (Multi-Tenant SaaS)** برای **مدیریت، اجرای و گزارش‌دهی آزمون‌های روان‌شناسی** است که در آن:

- **مرکز** (کلینیک، مطب، مشاوره مدرسه، سازمان) = یک Tenant کاملاً ایزوله.
- هر مرکز یک **بسته اشتراکی** می‌خرد که دو چیز را تعیین می‌کند: **دسترسی به چه آزمون‌هایی** + **سقف تعداد مراجع/آزمون**.
- مسیر اجرا: **منشی**، مراجع را ثبت می‌کند و آزمونی را برایش مشخص می‌کند → یک **QR Code** نمایش داده می‌شود → مراجع با موبایل اسکن می‌کند → **ثبت‌نام و رضایت‌نامه** → **آزمون امن و تطبیقی** → **نمره‌گذاری خودکار** → **گزارش تحلیلی حرفه‌ای**.
- آزمون پایه‌ای که در این نسخه به‌طور کامل ساخته می‌شود: **نئو پرسیون NEO-PI-R فرم بلند (۵ عامل / ۳۰_facet)** با بانک آیتم ۲۵۰ سوالی + ۴۵ آیتم اعتبار.
- موتور آزمون **تطبیقی (Adaptive / CAT-lite)** است: برای هر پارامتر به‌صورت پیش‌فرض ۲۰ سوال، اما بانک ۵۰ سوال دارد و در صورت عدم قطعیت، اضافه می‌پرسد تا **خطای معیار** زیر آستانه برود.
- ضدتقلب در سه لایه: **رفتاری (Runtime)**, **رمزنگاری/معماری (Server-authoritative)**, **روان‌سنجی (Post-hoc Indices)**.
- نصب روی **cPanel بدون SSH**: آپلود ZIP در File Manager → استخراج → ساخت Node.js Application از UI → باز کردن `/install` → **ویزارد ۵ مرحله‌ای** که خودش به MySQL وصل شده، جدول‌ها را می‌سازد، داده‌های پایه را می‌کارد و ادمین ارشد را می‌سازد.

**اصل حاکم بر فنی:** بدون وابستگی Native، بدون Build Step، بدون Docker، بدون Composer/npm install روی هاست. فقط Node.js + MySQL + فایل‌های استاتیک.

---

## ۱. اصول طراحی (Design Principles)

| # | اصل | معنا در عمل |
|---|-----|-------------|
| P1 | **هاست‌اشتراک‌محور** | هیچ وابستگی Native، هیچ Process پس‌زمینه، هیچ WebSocket پایدار، هیچ Task Queue خارجی. همه‌چیز Request/Response + Cron. |
| P2 | **سرور مرجع (Server-authoritative)** | کلاینت هرگز آیتم‌های آینده، کلید پاسخ، یا وزن نمره را نمی‌بیند. نمره فقط سمت سرور محاسبه می‌شود. |
| P3 | **ایزolation اجباری** | هیچ کوئری بدون `center_id` نوشته نمی‌شود؛ در سطح Repository و با تست خودکار تضمین می‌شود، نه با احتیاط برنامه‌نویس. |
| P4 | **صحت روان‌سنجی بر سرعت UI** | اگر یک قابلیت UX با اعتبار روان‌سنجی در تضاد باشد، قابلیت حذف می‌شود (مثلاً «بازگشت به سوال قبل»). |
| P5 | **بدون Build** | CSS/JS مستقیم در مرورگر. Template با توابع JS. بدون Webpack/Vite/Babel. Node >= 14 (CommonJS). |
| P6 | **قابل بازیابی** | قطعی اینترنت مراجع = از دست رفتن پاسخ‌ها نه؛ صف امضاشده محلی + همگام‌سازی مجدد. |
| P7 | **قابل ممیزی** | هر اکشن حساس در `audit_log` با IP، User-Agent، time، before/after. |
| P8 | **حداقل داده، حداکثر معنا** | گزارش نهایی طوری نوشته می‌شود که یک نوجوان ۱۳ ساله هم بفهمد؛ تفسیر تخصصی در بخش جدا. |

---

## ۲. نقش‌ها و سطح دسترسی (RBAC)

| نقش | دامنه | توانایی‌ها (خلاصه) |
|-----|-------|--------------------|
| `platform_owner` | سراسری | مدیریت مراکز، بسته‌ها، بانک آزمون، مجوزها، لاگ سیستم، بکاپ، Suspention، Impersonation (با لاگ)، گزارش‌های مالی |
| `center_owner` | یک مرکز | مالک حساب مرکز: پرسنل، اشتراک، مشاهده همه داده‌ها، خروجی کامل |
| `psychologist` | یک مرکز | پذیرش/رد نتایج، افزودن یادداشت بالینی، امضای گزارش، ویرایش تفسیر، مشاهده جلسات زنده |
| `receptionist` (منشی) | یک مرکز | ثبت مراجع، انتساب آزمون، تولید QR، مشاهده وضعیت، ارسال SMS/لینک — **بدون مشاهده محتوای پاسخ‌ها** |
| `client` (مراجع) | فقط خودش | ثبت‌نام، رضایت، اجرای آزمون، مشاهده گزارش خود (پس از آزادسازی مرکز) |

**قواعد امنیتی نقش‌ها:**
- منشی هرگز به متن سوالات پاسخ‌داده‌شده دسترسی ندارد؛ فقط `status`, `progress%`, `flags`.
- مراجع تنها با **توکن یک‌بارمصرف + رمز عبور جلسه** وارد می‌شود؛ لینک برای مرکز دیگر نامعتبر است.
- Impersonation ادمین پلتفرم فقط `read-only` و با بنر قرمز + لاگ.
- گزارش تا زمان «تأیید روان‌شناس» برای مراجع قابل مشاهده نیست (تنظیم سطح مرکز: auto-release / manual-release).

---

## ۳. معماری کلان

```
                        ┌──────────────────────────────┐
   مرورگر منشی/ادمین    │  Apache (cPanel)             │
   ─────────────────►   │  public_html/.htaccess        │
   مرورگر مراجع (QR)    │  Passenger: Node.js App       │
                        └──────────────┬───────────────┘
                                       │ node:http (بدون فریمورک)
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
 ┌─────────────┐              ┌─────────────────┐            ┌────────────────┐
 │ Router      │              │ Middleware Chain │            │ Static Server  │
 │ (prefix)    │              │ security/session │            │ public/assets  │
 └──────┬──────┘              │ /tenant /rbac    │            └────────────────┘
        ▼                     └─────────────────┘
 ┌──────────────────────────────────────────────────────────────────┐
 │  Domain Modules (src/modules)                                     │
 │  auth · centers · plans · staff · clients · catalog · assigns     │
 │  respondent · engine (adaptive) · runtime (answer) · scoring      │
 │  validity · reports · monitor · notify · billing · install        │
 └──────────────────────────────────────────────────────────────────┘
        │                                        │
        ▼                                        ▼
 ┌──────────────────┐                 ┌──────────────────────┐
 │ MySQL (mysql2)   │                 │ Crypto/Token Service │
 │ Pool + Tx        │                 │ AES-256-GCM, HMAC    │
 └──────────────────┘                 └──────────────────────┘
        ▲
        │ (هر روز) CronJob cPanel → /cron/run?token=...
 ┌──────┴───────────┐
 │ Scheduler: expiry │  subscription lapse, session GC, retention purge,
 │ /retention/GC     │  usage reset, daily digest
 └──────────────────┘
```

### ۳.۱ لایه‌ها
1. **Transport** — `node:http`، هندلر مرکزی، خطای global، request-id.
2. **Security/Middleware** — HSTS/CSP/X-Frame/CORP، CSRF double-submit + SameSite، Rate-limit (token bucket در جدول), session cookie امضاشده، tenant resolution, RBAC, body parse، size cap.
3. **Application** — Use-caseهای صریح (CreateClient, AssignTest, SubmitAnswer, GenerateReport).
4. **Domain** — موتور تطبیقی، اسکورر، نمایه‌های اعتبار، ماشین حالت جلسه آزمون.
5. **Infrastructure** — MySQL adapter، Logger، Crypto، QR، Tokenizer، Notification (SMS optional/pluggable).

### ۳.۲ استراتژی کلیدها و رمزنگاری
- `APP_KEY` ۳۲ بایت تصادفی در `install` تولید و در `config/secret.json` (خارج از دسترس وب، با deny در `.htaccess`) ذخیره می‌شود.
- کوکی سشن: **فقط شناسه تصادفی** + ذخیره سشن در جدول `sessions` (نه JWT سبکِ خود-توضیح؛ تا قابلیت ابطال فوری داشته باشیم).
- کوکی «وضعیت آزمون مراجع»: HMAC-SHA256 + رمزنگاری **AES-256-GCM** با کلید مجزا per-session (برای صف آفلاین پاسخ‌ها).
- قفل پاسخ‌ها: هر پاسخ با `seq`, `monotonic_ts`, `hmac(answer, seq, session_key)` ثبت می‌شود → **دستکاری تاریخچه در کلاینت بی‌اثر** است.
- کلمات عبور: `scrypt` (N=2^15, r=8, p=1) از `node:crypto` — بدون وابستگی Native.
- توکن‌های QR: ۱۲۸ بیت تصادفی، هش SHA-256 در DB، TTL ۲۴ ساعت، یک‌بارمصرف برای تبدیل به سشن.

---

## ۴. مدل داده (Database — MySQL InnoDB, utf8mb4_unicode_ci)

### ۴.۱ شناسایی و ایزولاسیون
- کلید اصلی همه جداول تجاری: `id BIGINT` **به‌علاوه** `center_id INT NOT NULL` و FK + Index ترکیبی که با `center_id` شروع می‌شود.
- همه کوئری‌ها از طریق `db.tenant(centerId, sql, params)` که وجود `center_id=?` در WHERE را **تحلیل متنی** و در صورت فقدان throw می‌کند.
- **تست انحصار**: مجموعه‌ای از تست‌های خودکار (`tests/isolation.test.js`) که دو مرکز ساختگی می‌سازد و برای هر endpoint لیست‌کننده، تلاش برای خواندن داده مرکز مقابل را با ۴۰۳ پاسخ‌انتظار بررسی می‌کند.
- شناسه‌های نمایشی (code) غیرترتیبی: `MRJ-7K2QF9`، `RPT-A83F2K1Q` — تا تخمین حجم و Enumerate ممکن نباشد.

### ۴.۲ موجودیت‌ها (۴۲ جدول)

**هسته پلتفرم**
| جدول | نقش | فیلدهای کلیدی |
|------|-----|----------------|
| `platform_settings` | تنظیمات سراسری (KV) | `k`, `v`, `updated_at` |
| `users` | همه حساب‌های انسانی/سازمانی | `id, center_id NULL, role, email/username, pass_hash, status, mfa_secret, last_login_at, failed_count` |
| `sessions` | سشن‌های سروری | `token_hash, user_id, center_id, ip, ua, expires_at, revoked_at` |
| `audit_log` | ردپای اکشن‌ها | `actor_id, actor_role, center_id, action, target_type, target_id, meta JSON, ip, ua, created_at` |
| `api_rate_buckets` | Rate-limit پایدار | `bucket_key, tokens, updated_at` |
| `login_attempts` | محافظت brute-force | `identifier, ip, ok, created_at` |
| `install_meta` | وضعیت نصب/اسکیمای مهاجرت | `version, checksum, applied_at` |

**تنت‌ها و اشتراک**
| جدول | نقش | فیلدهای کلیدی |
|------|-----|----------------|
| `centers` | مراکز | `id, slug, name, legal_name, owner_user_id, phone, national_id, address, city, timezone, status(trial/active/suspended/expired), branding JSON, settings JSON, created_at` |
| `center_staff_invites` | دعوت پرسنل | `token, center_id, email, role, expires_at, accepted_at` |
| `plans` | بسته‌ها | `id, code, name, price_minor, currency, billing_period, max_clients_total, max_clients_per_month, max_assessments_per_month, max_concurrent_sessions, allow_adaptive, max_items_cap, include_report_pdf, staff_seats, features JSON, status` |
| `plan_tests` | **مجوز آزمون هر بسته** | `plan_id, test_id, facets_override JSON, min_items_override` |
| `subscriptions` | اشتراک خریداری‌شده مرکز | `id, center_id, plan_id, starts_at, expires_at, seats, quota_clients, quota_assessments, status, auto_renew, price_paid_minor, notes` |
| `subscription_events` | تاریخچه تغییر بسته | `subscription_id, type(upgrade/downgrade/renew/lapse), meta JSON, created_at` |
| `invoices` | فاکتور | `number, center_id, subscription_id, amount_minor, status, due_at, paid_at, tracker_id` |
| `payment_refs` | ارجاع پرداخت (درگاه اختیاری) | `invoice_id, gateway, ref, amount, captured_at, meta JSON` |
| `usage_counters` | مصرف دوره‌ای | `center_id, period(YYYY-MM), metric, value` — **اتمی** با `ON DUPLICATE KEY UPDATE` |

**کاتالوگ آزمون (متا-درایو: هر آزمون، نه فقط NEO)**
| جدول | نقش | فیلدهای کلیدی |
|------|-----|----------------|
| `tests` | آزمون‌ها | `id, code(NEO-PIR), name, subtitle, version, language, answer_format JSON (5-point), scale_type, est_minutes, min_items, target_items, max_items, mode(adaptive/fixed/hybrid), scoring_engine(neo16/pi-r/…), norms_key, price_minor, category, is_public, requires_prescription, status, rubric JSON` |
| `test_params` | پارامترها/سازه‌ها (دامنه‌ها و facetها) | `id, test_id, code(N, N1..N6), level(domain/facet), parent_id, name, short_name, min_items, max_items, se_threshold, band_thresholds JSON, weight` |
| `test_items` | بانک آیتم | `id, test_id, param_domain, param_facet, stem, keying(+/-), loading, cost, k_delta, a_discrimination, b_difficulty NULL, k_hat NULL, reverse_pair_id, is_attention_check, is_validity, validity_scale(L/F/…), status, notes` |
| `test_item_keys` | کلید نمره (پنهان از کلاینت) | `item_id, scored_value JSON, facet_weight` |
| `test_norms` | جداول هنجار | `test_id, param_id, norm_key(iran-adult-2024), age_band, gender, percentile→raw→T (JSON)` |
| `test_bands` | تعریف باندهای تفسیری | `test_id, param_id, band_code, min_t, max_t, label, color` |
| `report_templates` | قالب گزارش | `id, test_id, code, name, body JSON, lang, is_default` |
| `content_blocks` | بلوک‌های تفسیر (نریشن) | `id, test_id, param_id, band_code, variant, audience(clinical/client), tone, text` — با **انتخاب شبه‌تصادفی** برای جلوگیری از تکرار عیناً یکسان |

**مراجع و جریان اجرا**
| جدول | نقش | فیلدهای کلیدی |
|------|-----|----------------|
| `clients` | مراجعان مرکز | `id, center_id, code, first_name, last_name, father, national_id(enc), dob, gender, education, marital, occupation, city, phone(enc), email, referral_source, purpose, clinician_note, tags JSON, status, created_by, created_at` |
| `client_consents` | رضایت‌نامه‌ها | `client_id, version, scope JSON, signed_at, ip, ua, signature_text, arch` |
| `registrations` | ثبت‌نام مراجع (اکانت سبک) | `id, center_id, client_id NULL→link, phone_hash, national_hash, password_hash, verification JSON, created_at, last_ip, device_fp` |
| `assignments` | انتساب آزمون | `id, center_id, client_id, test_id, assigned_by, due_at, mode_override, note, status(pending/started/completed/abandoned/expired/cancelled/flagged), token_hash, token_created_at, token_used_at, base_url` |
| `assessment_sessions` | جلسه اجرا | `id, center_id, assignment_id, client_ref, status, current_index, items_asked, started_at, last_activity_at, completed_at, duration_ms, ip, ua, device_fp, screen JSON, locale, timezone_offset, integrity_score, flags JSON, locked_by, session_key_hash` |
| `session_items` | آیتم‌های پرسیده‌شده (تاریخچه قطعی) | `session_id, seq, item_id, param_domain, param_facet, shown_at, answered_at, rt_ms, value_raw, value_scored, flagged, hmac` |
| `session_events` | رویدادهای ضدتقلب | `session_id, ts, type(BLUR/FULLEXIT/PASTE/COPY/RIGHTCLICK/DEVTOOLS/VIS/VIS_LOSS/DPRCHANGE/PRINT/KEY_COMBO/RESIZE/IDLE/OFFLINE/RESYNC/GEOFENCE/…) , meta JSON, severity, score_penalty` |
| `session_state` | کرسر موتور تطبیقی | `session_id, per_param JSON (n, sumw, sumw2, var_hat, se, band_posterior), pending JSON, snapshot_at` |
| `session_offline_queue` | بازیابی قطعی | `session_id, payload_enc, seqs, received_at, dup_count` |
| `responses_meta` | متادیتای پاسخ (برای IRT fit بعدی) | `session_id, seq, rt_ms, hesitation_ms, changed_focus, first_render_at` |
| `scores` | نتایج نهایی | `session_id, param_id, level, raw, weighted, t_score, z, percentile, band_code, sem, n_items, confidence, classification_prob JSON` |
| `validity_indices` | نمایه‌های اعتبار | `session_id, scale(L/F/ATT/CONS/ACQ/EXT/VAR/RND/RT/IRT-FIT), value, percentile, verdict(ok/warn/fail), detail JSON` |
| `reports` | گزارش‌های تولیدشده | `id, code, center_id, client_id, session_id, test_id, status(draft/needs_review/published/void), version, data JSON (snapshot غیرقابل‌تغییر), narrative JSON, pdf_meta, published_by, published_at, share_token, verified_at` |
| `report_reviews` | حلقه تأیید بالینی | `report_id, reviewer_id, action(approve/amend/reject), note, created_at` |
| `report_shares` | لینک اشتراک | `report_id, token, expires_at, views, allow_download, watermark` |
| `monitor_snapshots` | مانیتورینگ زنده | `session_id, ts, progress, event_delta, risk, latency_ms` |
| `notifications` | نوتیفیکیشن (داخلی/SMS/Email) | `center_id, to, channel, template, payload JSON, status, sent_at, provider_ref` |
| `sms_providers` | تنظیمات پیامک هر مرکز | `center_id, provider(line1/…, custom), api_key(enc), sender, template_map JSON, enabled` |
| `qr_codes` | QR و بصری‌سازی | `assignment_id, kind(screen/print), svg_cache, png_cache BLOB, expires_at, scans` |
| `tags`, `client_tag_map` | برچسب‌های مرکز | چند به چند |
| `jobs` | صف ساده (Cron-driven) | `kind, payload JSON, run_at, attempts, status, last_error` |
| `backup_markers` | وضعیت Export/Import | `id, center_id, kind, path, checksum, created_at` |

### ۴.۳ ایندکس‌گذاری (نکات عملکرد روی هاست ضعیف)
- `session_items (session_id, seq)` UNIQUE — صفحه‌بندی تاریخچه بدون Sort.
- `assignments (center_id, status, created_at)` — داشبورد منشی.
- `clients (center_id, phone_hash)` UNIQUE مشترک، `clients (center_id, last_name)` برای جستجو.
- `usage_counters (center_id, period, metric)` UNIQUE.
- هیچ `JOIN` بزرگ در مسیر داغ (اجرای آزمون) — جلسه از `session_state` تک‌ردیفه خوانده می‌شود.
- Report generation یک‌بار و **Snapshot در JSON**؛ بازخوانی گزارش هیچ کوئری اسکورینگ ندارد.

---

## ۵. جریان‌های اصلی (User Journeys)

### ۵.۱ ثبت مرکز توسط پلتفرم (Onboarding)
`platform_owner → Centers → + New Center` → فرم ۴ بخشی (مشخصات حقوقی، تماس، آدرس، بسته اولیه) → ساخت خودکار:
`centers` + `users(center_owner)` + `subscriptions` (trial ۱۴ روزه یا فعال) + `usage_counters` صفر + QR branding.
مرکز: لینک فعال‌سازی با توکن ۷۲ ساعته → تنظیم رمز → ورود.

### ۵.۲ ثبت مراجع و صدور QR (منشی)
1. منشی: `Clients → + New` (نام، کد ملی، موبایل، تاریخ تولد، جنسیت، تحصیلات، هدف ارجاع). تکراری بودن کد ملی/موبایل در همان مرکز → هشدار ادغام.
2. `New Assignment`: انتخاب آزمون (فقط **مجاز در بسته**) → انتخاب حالت (تطبیقی/کامل) → سرصفحه اطلاعات جمعیتی → تعیین مهلت → یادداشت بالینی برای روان‌شناس.
3. **اعتبارسنجی سقف پیش از صدور**: (الف) اشتراک فعال؟ (ب) سقف مراجع کل؟ (ج) سقف مراجع ماهانه؟ (د) سقف آزمون ماهانه؟ (ه) تعداد جلسات همزمان فعال؟ اگر هر کدام رد شد → پیام دقیق + پیشنهاد ارتقای بسته، و **کتابچه مصرف** نشان داده می‌شود.
4. خروجی: صفحه QR تمام‌صفحه (قابل چاپ A5 با سربرگ مرکز) + لینک کوتاه + دکمه ارسال پیامک (لینک + رمز یکبارمصرف) + «چیدمان چاپ چند QR».
5. QR → `https://host/p/<token>` (توکن ۲۲ کاراکتر). **هیچ ID مراجعی در URL نیست** (جلوگیری از Enumeration).

### ۵.۳ مسیر مراجع (Respondent)
```
/scan → صفحه خوش‌آمد مرکز (برندینگ، نام آزمون، زمان تقریبی)
      → احراز: رمز یکبارمصرف ۶ رقمی (چاپ‌شده/پیامک) + کد ملی ۴ رقم آخر
      → ثبت‌نام: نام و نام خانوادگی، جنسیت، تاریخ تولد، تحصیلات، شغل، تماس
      → فرم اطلاعیه محرمانگی + رضایت‌نامه (اسکرول تا انتها + تایپ «می‌پذیرم» + چک‌باکس)
      → آموزش «چگونه پاسخ دهیم» (۴ اسلاید، نمونه سوال تمرینی)
      → چک‌لیست آمادگی: باتری>۳۰٪، اینترنت، محیط خلوت، هدفون اختیاری، صفحه‌نمایش>۵ اینچ
      → قفل تمام‌صفحه + شروع
      → اجرای آیتم‌ها (۱ آیتم در صفحه، بدون بازگشت، تایمر، ذخیره خودکار رمزنگاری‌شده)
      → پایان → «در حال تحلیل» → پیام انتظار با تخمین زمان
      → تکمیل پروفایل جمعیتی تکمیلی (در صورت نیاز آزمون)
      → صفحه «گزارش شما آماده شد» → مشاهده (پس از تأیید مرکز) با واترمارک + کد اصالت
```

### ۵.۴ رویت و تأیید نتایج (روان‌شناس)
صفحه **صف بررسی**: جلسات تکمیل‌شده + امتیاز اعتبار + پرچم‌ها (مثلاً «۲۴٪ پاسخ‌ها زیر ۱.۱ ثانیه», «پاسخ Long-String», «L=۷۸T»).
روان‌شناس می‌تواند: تفسیر را ویرایش کند، یادداشت بالینی اضافه کند، «نیاز به اجرای مجدد» علامت بزند، گزارش را **منتشر** کند (برای مراجع قابل دیدن شود) یا باطل کند.
گزارش نهایی نسخه‌بندی می‌شود (`v1, v2`) و هر نسخه immutable است.

### ۵.۵ گزارش‌گیری و آمار مرکز
داشبورد: تعداد مراجعان، نرخ تکمیل (Completion Rate), میانگین زمان، ریزش در میانه آزمون، توزیع باندهای ۵ عامل، توزیع سنی/جنسیتی، مصرف بسته با Progress Bar، پرچم‌های اعتبار در ۳۰ روز، آزمون‌های پرتکرار، عملکرد پرسنل. خروجی: CSV, JSON, PDF (چاپ).

---

## ۶. موتور آزمون تطبیقی (Adaptive Engine) — مهم‌ترین بخش

### ۶.۱ چرا تطبیقی و چگونه دقیق؟
هدف: هر **پارامتر** (۵ عامل اصلی NEO) با دقت کافی اندازه گرفته شود، با کمترین تعداد سوال.

نمای پارامتر: θ (تقریب نرمال). برای هر آیتم $i$ با بار $a_i$، دشواری $b_i$، پاسخ $u_i\in\{0..4\}:$

```
P(u_i | θ) = GRM (Graded Response Model, Samejima)
I_i(θ) = Σ_k P_k(θ) · (∂ln P_k/∂θ)²      ← اطلاعات فیشر آیتم
SE(θ) = 1 / sqrt( Σ_{i∈A} I_i(θ) + 1/σ₀² )  ← پیش‌شکل نویزی σ₀ = 1.0
```

### ۶.۲ قوانین توقف (Termination Rules) — برای هر پارامتر
`stop(param)` اگر **همه** برقرار باشند:
1. `n_items ≥ min_items` (پیش‌فرض **۲۰**)
2. `SE(θ) ≤ se_threshold` (پیش‌فرض **0.25**; معادل اتکاپذیری ≈ 0.94)
3. **ثبات باند**: باندهای تفسیری ۵ گانه → `max_k P(band_k) ≥ 0.85` در ۳ مرحله اخیر
4. **پوشش facet**: هر ۶ facet آن عامل ≥ `facet_min` (پیش‌فرض ۳) مشاهده با `|fit|` قابل قبول
5. `n_items < max_items` (پیش‌فرض **۳۴**)، در غیر این صورت توقف اجباری با وضعیت `truncated_low_confidence`

ادامه: در صورت عدم تحقق، موتور **بلوک ۴ آیتمی** اضافه می‌کند و دوباره ارزیابی می‌کند. اگر پس از ۲ بلوک SE کاهش نیافت (< ۳٪)، به‌جای اضافه‌پرسی بی‌پایان، آیتم‌های با تمایز بالاتر (بالاترین $a_i$) انتخاب و وضعیت `bank_exhaust_risk` ثبت می‌شود (و به ادمین آزمون هشدار داده می‌شود که آیتم باکیفیت‌تر به بانک اضافه کند).

### ۶.۳ انتخاب آیتم (Item Selection)
```
score(candidate) =
    w1 · Info(candidate | θ̂_domain)          // بیشترین اطلاعات در نقطه فعلی
  + w2 · FacetDeficit(candidate.facet)        // جبران کمبود پوشش facet
  + w3 · CoverageNovelty(candidate)           // پاداش آیتم‌های کمتر دیده‌شده (کاهش افشای آیتم)
  - w4 · RepetitionPenalty(facet/domain)      // جریمه تکرار facet در پنجره اخیر
  - w5 · PrimingRisk(same-content-neighbor)   // آیتم‌های هم‌مفهوم فاصله می‌گیرند
  - w6 · Fatigue(index)                       // آیتم‌های طولانی‌تر به انتها
  + w7 · ValidityMix()                        // درج منظم آیتم اعتبار
```
آستانه‌های پیش‌فرض: w = (1.0, 0.85, 0.25, 0.9, 0.7, 0.4, 0.5) — قابل تنظیم از پنل ادمین آزمون و قابل قفل در بسته.

### ۶.۴ پراکنده‌سازی (Scatter) — «سوالات یک پارامتر پشت سر هم نباشند»
- **دورکردن سخت**: `same facet → فاصله ≥ 4`, `same domain → فاصله ≥ 2` (به جز در آیتم‌های «معکوسِ هم‌جفت» که فاصله دقیق ۶ تا ۱۲ دارند).
- **دورگردان (Round-Robin Weighted)**: سهمیه هر دامنه در هر ۱۰ آیتم ≈ سهم وزنی آن دامنه؛ موتور در هر قدم دامنه‌ای را برمی‌گزیند که «کمترین n نسبت به سهمیه» + «بیشترین SE» را دارد.
- **جفت‌های معکوس (Mirror Pairs)**: ۱۶ جفت آیتم معکوس‌نویسه در بانک با `reverse_pair_id` مشترک؛ فاصله تصادفی ۶–۱۲ آیتمی. این‌ها ماده خام شاخص `CONS` هستند.
- **آیتم‌های توجه (Attention Checks)**: ۶ مورد، در موقعیت‌های شبه‌تصادفی با حداقل فاصله ۱۵ آیتم، متن صریح («برای این مورد گزینه «کاملاً مخالفم» را بزنید»).

### ۶.۵ حالت‌های اجرا
| حالت | توضیح | کاربرد |
|------|-------|--------|
| `adaptive` | ۲۰ حداقل → تا ۳۴، توقف با SE | پیش‌فرض بسته‌های اقتصادی |
| `fixed_full` | هر ۲۴۰ آیتم کانونیکال، ترتیب تصادفی، بدون بازگشت | پژوهش، مرجعیت روان‌سنجی، دعوای حقوقی |
| `hybrid` | ۱۲۰ آیتم کانونیکال + تطبیقی برای باقی‌مانده | تعادل |
| `short_screen` | ۶۰ آیتم (فقط ۵ دامنه، facetها `not_assessed`) | غربالگری سازمانی |
پیش‌فرض هر بسته: `allow_adaptive` + `max_items_cap`. هر تغییر حالت در جلسه **لاگ** می‌شود.

### ۶.۶ کالیبراسیون و نگهداری بانک
`test_items` دارای `a_discrimination`, `b_difficulty`, `k_hat` (پارامتر GRM) است. برای آیتم‌های جدید، مقادیر اولیه از **پاسخ‌های واقعی انباشته‌شده** با اسکریپت `tools/calibrate.js` (EM ساده / MML حاشیه‌ای) برآورد می‌شود و تا زمان `status=calibrated` در انتخاب تطبیقی **وزن کم** می‌گیرند (exploration با ۵٪ سهم، کاهش‌یافته). گزارش `item_stats` (نرخ مشاهده، همبستگی corrected-total، SE) در پنل ادمین پلتفرم.

---

## ۷. آزمون NEO-PI-R در این نسخه (تحویل MVP)

### ۷.۱ بانک آیتم
- **۲۵۰ آیتم** = ۵ دامنه × ۵۰. (۴۸ آیتم کانونیکال هر دامنه = ۲۴۰ = فرم بلند + ۲ رزرو تطبیقی)
- هر آیتم: `stem` فارسی ساده، `keying` (+/−)، `loading`, `a`, `b`, `facet`, `reverse_pair_id` (برای ۱۶ جفت).
- **۴۵ آیتم اعتبار** به‌صورت جدا در بانک: `L=20` (دفاعی/مثبت‌نمایی), `F=12` (نادرست/فانتزی), `ATT=6` (توجه), `SOC-DES=7` (مدیریت برداشت).
- مقیاس پاسخ ۵ درجه‌ای نئو: `۱ کاملاً مخالفم · ۲ مخالفم · ۳ نظری ندارم · ۴ موافقم · ۵ کاملاً موافقم` (نمره‌گذاری ۰–۴ با کلید).

### ۷.۲ سنجش «قابل فهم برای کودک ۱۰ ساله» (Readability Gate)
قاعده نوشتاری که در **CI تست** سخت‌گیری می‌شود:
- طول آیتم ≤ **۱۲ واژه** فارسی، حداکثر ۱ جمله، بدون «که/تا/اگر»های تودرتو.
- بدون واژگان انتزاعی سطح بالا (مثلاً «درون‌گرایی»، «وظیفه‌شناسی»، «تکانشگری» در متن آیتم **ممنوع**).
- افعال ماضی ساده/مضارع اخباری، فاعل صریح («من»), مرجع مشخص.
- هر آیتم **یک رفتار عینی** یا **یک تجربه درونی** می‌سنجد — ترکیبی نیست («double-barreled» ممنوع).
- پاسخ «بله/خیر» مبهم ندارد؛ همه به طیف موافقت.
- **واژه‌نامه سطح‌بندی‌شده**: هر آیتم با `gloss` اختیاری برای راهنمای حین آزمون (مثلاً «تردید: زیاد فکر کردن قبل از تصمیم»).
- تست CI: `tools/readability.js` → اگر آیتم > ۱۲ واژه، ≥ ۲ «و» ربطی، یا از لیست `BANNED_WORDS` داشت → **Build fail**.

### ۷.۳ «متخصص‌ستیزی» (Expert-Proofing) — چطور تخصص، جواب را خراب نکند
| مکانیزم | توضیح |
|---------|-------|
| **عدم افشای سازه** | هیچ عنوان دامنه/facet در رابط مراجع نمایش داده نمی‌شود؛ حتی شماره آیتم با کد بی‌معناست. |
| **ترتیب تصادفی + پنهان‌سازی الگو** | آیتم‌های یک facet پراکنده (≥۴ فاصله)؛ هیچ الگوی «۲۰ سوال اول = اضطراب» وجود ندارد. |
| **توزیع متوازن کلیدها** | در هر بلوک ۲۰ آیتمی ≈ ۵۰٪ کلید معکوس → «همه ۵ بزنم» پروفایل را خراب می‌کند و توسط `EXT/VAR/ACQ` لو می‌رود. |
| **آیتم‌های رفتاری به‌جای برچسب** | به‌جای «من منظم‌ام» → «روی میز کارم همه‌چیز جای مشخص خودش را دارد». |
| **جابجایی معنایی (Semantic Distance)** | آیتم‌هایی که «پاسخ مطلوب اجتماعی» یکسان دارند کنار هم قرار نمی‌گیرند. |
| **Mirror Pairs** | متخصص اگر بخواهد پروفایل بسازد، باید دو نسخه یک جمله با جهت مخالف را هم‌زمان حفظ کند؛ `CONS` افت می‌کند. |
| **جای‌گذاری‌های «طعم‌دار» (Distractor Framing)** | برخی آیتم‌ها ظاهراً بی‌ربط‌اند (پرسش‌های حاشیه‌ای واقعی نئو) تا هدف‌گیری آسان نشود. |
| **تأخیر پاسخ طبیعی** | الزام به حداقل زمان نمایش (`min_render_ms` بر اساس طول متن) → پاسخ آنی ۰/۴/۵ به هر سوال ناممکن می‌شود؛ `RT-Profile` ثبت می‌شود. |
| **نمای L و SOC** | «من هرگز دروغ نگفته‌ام» → اگر همه مثبت‌نمایی کنند، T(L) > ۶۵ و **گزارش با هشدار «پروفایل احتمالاً ایده‌آل‌سازی‌شده؛ برای تصمیم بالینی معتبر نیست»** صادر می‌شود. |
| **دستگاه «درمان‌نویسی‌نشده»** | اگر `self-deception` و `impression-management` هر دو بالا باشند، تفسیرهای دامنه به «تحت‌الشعاع اعتبار» تبدیل می‌شوند (نه عدد قطعی). |
| **آیتم‌های نامعقول F** | ۱۲ مورد: «تاکنون ده بار جایزه نوبل گرفته‌ام». |
| **آزمایش انبارش (Bank Rotation)** | هر مرکز در هر جلسه subset تصادفی از بانک مجاز را می‌بیند → «اشتراک‌گذاری جواب» در گروه‌های تلگرامی بی‌اثر می‌شود (پاسخ هر نفر متفاوت). |

### ۷.۴ نمره‌گذاری و تفسیر
- **Raw** → **Weighted** (بار `loading`) → **T-Score** با جداول هنجار `test_norms` (پیش‌فرض: `iran-adult-2024`، قابل ویرایش در پنل، با نسخه).
- باندها: `T < 35 خیلی پایین`, `35–44 پایین`, `45–55 متوسط`, `56–65 بالا`, `>65 خیلی بالا` (قابل تنظیم هر facet).
- **SE هر نمره گزارش می‌شود** و اگر `SE > 0.35` یا `CONFIDENCE < 0.75` تکیه‌گاه آماری نمره با «⚠︎ دقت پایین» نمایش داده می‌شود (نه پنهان).
- **Facet-level narrative** برای ۳۰ facet، انتخاب‌شده از `content_blocks` با واریانت‌های متعدد (تا گزارش‌ها کپی هم نباشند).
- **ترکیب‌ها (Configural)**: قواعد سطح بالا مثل `N↑ & C↓ → آسیب‌پذیری در استرس / ریسک تعویق`, `E↑ & A↓ → سبک تعامل رقابتی`, `O↑ & C↓ → ایده‌های زیاد، اجرای کم`. (حداقل ۴۵ قاعده در v1)
- **شاخص‌های خروجی**: ۵ دامنه + ۳۰ facet + ۵ نمایه اعتبار + «پروفایل بحرانی» + «سبک تصمیم» + «توصیه‌های رشد ۳ ماهه» + «پیشنهادهای مداخله» + «پرسش‌های پیشنهادی برای جلسه بازخورد» + «هشدار ارجاع» (مثلاً N3 T≥۷۰ → ارجاع بالینی فوری در متن جدا، با لحن غیرترس‌آلود).
- خروجی: صفحه HTML چاپی A4 RTL، PDF (از طریق چاپ مرورگر + `@media print`)، PNG نمودار رادار سمت سرور (SVG)، لینک اصالت‌سنجی (کد گزارش + رمز ۴ رقمی).

---

## ۸. سیستم ضدتقلب (سه لایه)

### لایه A — Runtime مرورگر (`public/js/hardened.js`)
| رویداد | تشخیص | اقدام فوری |
|-------|--------|------------|
| خروج از تمام‌صفحه | `fullscreenchange` | اخطار مودال + شمارش؛ ۳ بار → تعلیق و گزارش به مرکز |
| تغییر تب / Window blur | `visibilitychange`, `blur`, `focus` | ثبت زمان؛ > ۸ ثانیه → پرچم `TAB_OUT` |
| کپی/کات/پاست | `copy/cut/paste/contextmenu` | بلوکه + پرچم `CLIPBOARD` |
| انتخاب متن | CSS `user-select:none` + `selectionchange` | پرچم |
| کلیدهای توسعه‌دهنده | F12 / Ctrl+Shift+I/J/C / Ctrl+U | پرچم `DEVTOOLS_KEY` + کور کردن `console` موقت |
| باز کردن DevTools | `window.outerHeight-innerHeight` / `debugger`-timing / `log`-size heuristic | پرچم `DEVTOOLS_OPEN` |
| تغییر ابعاد غیرعادی (Overlay/PiP) | `resize` + DPR | پرچم |
| شبیه‌ساز لمسی/اتوماسیون | `navigator.webdriver`, `chrome.cdc_*`, پروفایل تایمر | پرچم `AUTOMATION` |
| چاپ | `beforeprint` | بلوکه + پرچم |
| بی‌حرکتی طولانی | تایمر | مکث تایمر (عدالت) + `IDLE` |
| قطع اینترنت | `offline` + watchdog | صف آفلاین امضاشده، banner، Resync |
| چند دستگاه/چند تب | `BroadcastChannel` + lock سرور | ابطال سشن دوم |
| صفحه‌نمایش کوچک | media query | اخطار (اجازه با تأیید) |
| واترمارک | نام مراجع + IP + زمان روی متن سوال (نیمه‌شفاف) | بازدارندگی اسکرین‌شات |

> **محدودیت صادقانه**: هیچ راه‌حل مرورگری مقابل یک متقلب مصمم با دوربین/دستگاه دوم مقاوم نیست. استراتژی: **هزینه و ریسک متقلب را بالا + اثرش را با لایه C خنثی کنیم** + **شناسایی آماری پس‌از-واقع**.

### لایه B — معماری سرور (موثرترین لایه)
- آیتم‌ها **Stream** می‌شوند: `POST /engine/next-item` یک‌به‌یک با HMAC; آیتم بعدی تا ثبت قبلی ارسال نمی‌شود → **خزش/اسکرپ ۲۵۰ سوال عملاً ناممکن**.
- **رتبه‌بندی زمان پاسخ**: `rt_ms` و `first_render_at`؛ اگر < `min_valid_rt` → اعتبار پاسخ با `pending_retest` و پرچم `TOO_FAST`.
- **Signature زنجیره‌ای** (Hash-chain): `h_n = HMAC(h_{n-1}, seq|item|value|ts)` → هر بازنویسی تاریخچه قابل‌کشف.
- **اتصال سشن به IP/UA/Fingerprint** soft (مقدار تغییر → پرچم، نه ابطال ناگهانی).
- **Rate-limit شدید** روی `next-item` و `answer` (هر ۲–۴ ثانیه یک).
- **GEOFENCE اختیاری**: اگر مرکز فعال کند، مغایرت استان/کش → پرچم.
- **کواتایزیشن پاسخ (Answer Quorum)**: در حالت `fixed_full` آیتم‌های مهم از ۲ مسیر وزن می‌شوند (mirror) و مغایرت → وزن صفر.
- **هیچ پاسخ درست/وزن در client bundle نیست** — و هیچ `source map` تولید نمی‌شود.

### لایه C — نمایه‌های روان‌سنجی (پس‌از‌واقع)
| کد | نام | روش | آستانه اخطار |
|----|-----|-----|--------------|
| `L` | مثبت‌نمایی/دفاعی | شمارش کلید مطلوب-اجتماعیِ ردشده/پذیرفته | T ≥ ۶۵ warn، ≥ ۷۲ fail |
| `F` | نادرست/فانتزی | آیتم‌های نامعقول | ≥ ۶ مورد fail |
| `ATT` | آیتم‌های توجه | تطبیق با دستور صریح | ≥ ۱ غلط warn، ≥ ۳ fail |
| `CONS` | بی‌ثباتی | درصد مغایرت جفت‌های معکوس | > ۳۵٪ warn، > ۵۰٪ fail |
| `ACQ` | تسویق (acquiescence) | درصد «بله‌گویی» مستقل از جهت | ≥ ۷۵٪ یا ≤ ۲۵٪ |
| `EXT` | افراطی‌گری | درصد ۱ و ۵ | ≥ ۷۰٪ |
| `VAR` | تنوع | SD پاسخ‌ها | ≤ ۰.۶ |
| `RND` | تصادفی‌گری | آنتروپی + autocorrelation + longest-string | Longest run ≥ ۱۲ یا ρ₁ ≥ ۰.۷ |
| `RT` | پروفایل زمان | median/σ RT، «RT ثابت غیرانسانی» (CV < ۰.۰۵) | flag |
| `FIT` | برازش IRT | person-fit `z_Mn` (Misu‑Nagatomo/Std-Resid) | \|z\| > ۲.۵ |
| `SML` | پروفایل هموار/تخت | SD نمرات facet | < ۲ T-unit |
| `DIG` | انگشت‌شمار (digit preference) | توزیع ارقام | flag |

**حکم نهایی (Integrity Verdict)** = تابع وزنی از (A) رویدادهای محیطی با جریمه پلکانی، (B) نمایه‌های C، (C) تکمیل‌بودن، (D) زمان کل نسبت به `est_minutes`. خروجی: `VALID`, `VALID_WITH_CAVEAT`, `QUESTIONABLE`, `INVALID`. گزارش در دو حالت آخر **قفل تفسیر** دارد و فقط با تأیید دستی روان‌شناس منتشر می‌شود.

---

## ۹. API (نمونه — همه در `/api/v1`, JSON، نسخه‌دار)

**Auth**
`POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/mfa/verify` · `POST /auth/password/reset`

**Platform**
`GET/POST /centers` · `PATCH /centers/:id` · `POST /centers/:id/suspend` · `POST /centers/:id/impersonate`
`GET/POST/PATCH /plans` · `PUT /plans/:id/tests` · `GET /plans/:id/matrix`
`GET /tests` · `POST /tests` · `GET/POST /tests/:id/items` · `POST /tests/:id/items/import` (CSV) · `GET /tests/:id/item-stats`
`GET /reports/platform` · `GET /audit`

**Center**
`GET/PATCH /center/profile` · `GET /center/usage` · `GET /center/invoices`
`GET/POST/PATCH/DELETE /clients` · `GET /clients/:id` · `POST /clients/import` · `POST /clients/:id/merge`
`GET/POST /staff` · `POST /staff/:id/deactivate` · `GET /staff/:id/activity`
`GET/POST /assignments` · `POST /assignments/:id/cancel` · `GET /assignments/:id/qr.svg` · `GET /assignments/:id/qr.png` · `POST /assignments/:id/resend-link`
`GET /sessions/live` (SSE جایگزین: long-poll) · `GET /sessions/:id` · `GET /sessions/:id/events` · `POST /sessions/:id/terminate`
`GET /results` · `GET /results/:sessionId` · `GET/POST /reports` · `POST /reports/:id/publish` · `POST /reports/:id/review` · `GET /reports/:id/pdf` · `GET /reports/:id.json`
`POST /settings/sms` · `GET /export/clients.csv` · `POST /export/center.json` (GDPR-style full export) · `POST /center/delete-request`

**Respondent (بدون احراز کاربر، با توکن/سشن مراجع)**
`GET /p/:token` (وضعیت) · `POST /p/:token/verify` (OTP + کد ملی) · `POST /p/register` · `POST /p/consent` ·
`POST /p/session/start` · `GET /p/session/next-item` · `POST /p/session/answer` · `POST /p/session/sync` (صف آفلاین) ·
`POST /p/session/event` (ضد‌تقلب) · `POST /p/session/finish` · `GET /p/session/state` ·
`GET /me/report/:code` · `POST /me/verify-report`

**Cron (توکن‌دار از cPanel)**
`GET /cron/run?token=...` → `scheduler.runAll()`: انقضای اشتراک، پاک‌سازی سشن‌های رهاشده، شمارش دوره مصرف، حذف داده به‌ازای retention، ساخت بکاپ، ارسال اخطارها، پردازش `jobs`.

---

## ۱۰. نصب روی cPanel بدون SSH (مسیر واقعی کاربر)

### ۱۰.۱ پیش‌نیاز (چک‌لیست)
- میزبانی **cPanel/CloudLinux** با **Select Node.js Application / MultiNodeJS** (Node 14+؛ توصیه 18/20).
- دیتابیس **MySQL/MariaDB** + کاربر (ساخت از MySQL Databases).
- دامنه/زیردامنه با **HTTPS (AutoSSL)**.
- File Manager (برای آپلود/استخراج ZIP) — **بدون Terminal**.

### ۱۰.۲ مراحل
```
1) ZIP «نصب آماده» را در public_html (یا زیرشاخه) استخراج کن
2) cPanel → Setup Node.js App → Create Application
   • Node Version: 20 • Application Mode: Production
   • Application Root: /home/u/public_html/app   (یا هر مسیر)
   • Application URL:  psyz.example.com
   • Application Startup File: server.js
   • Passenger Environment: APP_ENV=production
3) (اختیاری) Run NPM Install → پکیج‌ها از قبل در ZIP داخل node_modules هست؛ لازم نیست
4) Save & Restart → باز کردن https://psyz.example.com/install
```
### ۱۰.۳ ویزارد نصب (`/install`) — ۵ مرحله، با نوار پیشرفت
| مرحله | محتوا |رفتار سامانه |
|-------|-------|-------|
| ۱. کنترل پیش‌نیاز | Node version، نسخه MySQL، `utf8mb4`, وضعیت `sql_mode`, دسترسی `CREATE/ALTER/INDEX`, نوشتن در `config/`, HTTPS, `gd/bcmath` نامربوط، زمان‌بندی، `max_allowed_packet`, `open_basedir` | هر مورد ✅/⚠︎/❌ با **دستور رفع** فارسی |
| ۲. اتصال MySQL | host (پیش‌فرض `localhost`)، پورت، نام DB، کاربر، رمز + **تست اتصال زنده** (`SELECT VERSION()`) + نمایش نسخه و `user()` | اگر SSL در دسترس → پیشنهاد |
| ۳. تنظیمات اپ | نام پلتفرم، دامنه (base URL)، منطقه زمانی (`Asia/Tehran`)، **تولید خودکار APP_KEY** (با نشان‌دادن ۳۲ کاراکتري)، retention روزها، حالت ایمیل/SMS | نوشتن `config/app.json` + `config/secret.json` با chmod 600 |
| ۴. ساخت پایگاه داده | اجرای ترتیبی `database/migrations/*.sql` داخل **ترanzاکشن** به‌ازای فایل + ثبت در `install_meta` + نمایش لاگ زنده (SSE) | **Idempotent**: اگر جدول موجود بود، SKIP با هشدار؛ `--force` نیاز به تأیید |
| ۵. ادمین و داده پایه | فرم ادمین (نام، ایمیل، رمز قوی) + **seed**: ۴ بسته، ۱ آزمون NEO (۲۵۰+۴۵ آیتم، ۳۰ param، norms، bands، ۵۰۰+ بلوک تفسیر)، قالب گزارش، تنظیمات پیش‌فرض، یک مرکز نمونه (اختیاری) | ورود به پنل با «پیش‌نمایش سریع» |
| پایانی | **Install Lock** (`config/install.lock` + `INSTALL_ALLOWED=false`) + راهنمای فعال‌سازی Cron + چک‌لیست امنیتی + دکمه «حذف فایل نصب از روی هاست» | نمایش لینک ورود |

### ۱۰.۴ نکات فنی سازگاری هاست
- **Node ≥ 14، CommonJS، بدون top-level await، بدون `fetch` داخلی** (برای SMS از `node:https` استفاده می‌کنیم).
- `package.json` با `"engines"` و بدون اسکریپت build. `node_modules` به‌صورت **bundle** در ZIP.
- `.htaccess` در `public_html`: `PassengerAppRoot`, `PassengerNodejs`, `PassengerStartupFile`, `PassengerEnv`, `RewriteBase` برای زیرشاخه, `deny` برای `config/`, `data/`, `src/`, `database/`.
- اگر هاست Passenger ندارد → **حالت جایگزین: Proxy** با Node via `PM2`/`nohup` و `.htaccess` proxy، یا **حالت زیردامنه + systemd-less launcher** (`/launch.sh` با SSH) — در مستندات پوشش داده می‌شود.
- **Bower/CDN صفر**: همه فونت‌ها (Vazirmatn) و CSS/JS محلی. آفلاین‌کار کردن تستر با Service Worker (cache-first برای UI، network-first برای آیتم).
- Timeout هاست: هر پاسخ < ۳ ثانیه؛ تولید گزارش در `jobs` با retry و UI «در حال آماده‌سازی» + Polling.
- `mysql2` بدون Promise pool wrapper + reconnect با `ping` و retry نمایی.
- **Timezone**: همه جا UTC در DB؛ نمایش `Asia/Tehran`؛ تاریخ شمسی برای رابط با `Intl.DateTimeFormat('fa-IR-u-ca-persian')` + fallback دستی.
- **Fallback بدون Passenger**: فایل `deploy/php-bootloader.php` (اختیاری) که با `shell_exec` چک می‌کند و راهنمای دقیق می‌دهد؛ هرگز بدون Passenger کار نمی‌کند و صادقانه پیام می‌دهد.

---

## ۱۱. پنل‌ها و صفحات (UI)

**پلتفرم (ادمین)**: داشبورد فروش/مراکز فعال، CRUD بسته‌ها با Matrix آزمون↔بسته، CRUD آزمون و آیتم (ویرایشگر بانک + Import CSV + پیش‌نمایش تطبیقی)، نظارت آیتم‌ها، گزارش‌های مالی، تنظیمات پلتفرم، لاگ، ابزار باکاپ/Restore، صفحه «تست موتور» (شبیه‌ساز پاسخ).

**مرکز**: داشبورد (KPI + مصرف بسته)، مراجعان (جدول + فیلتر + پروفایل ۳۶۰ درجه با timeline)، انتساب‌ها (کانban وضعیت)، **اتاق مانیتورینگ زنده** (جدول جلسات در حال انجام با نوار پیشرفت، رویدادها، پرچم‌ها)، نتایج و گزارش‌ها (کتابخانه + جستجو + نسخه‌ها)، صف تأیید بالینی، پرسنل، تنظیمات (برندینگ/لوگو/رضایت‌نامه/پیامک/حریم خصوصی/انتشار خودکار)، فاکتور.

**مراجع**: RTL، کنتراست بالا، فونت ۱۸–۲۰px، دکمه‌های بزرگِ ۵ گزینه‌ای با برچسب فارسی + آیکون، نوار پیشرفت بالا، تایمر با «اضافه زمان در دسترس»، دکمه کمک، بدون بازگشت، ذخیره خودکار با نشانگر «✓ ذخیره شد».

**گزارش**: ۵–۹ صفحه A4: شناسنامه + اعتبار + نمای کلی + نمودار رادار ۵ عاملی + ۳۰ facet (هر دامنه ۱ صفحه با نمودار میله‌ای facet) + تفسیر ترکیبی + نقاط‌قوت/ریسک + توصیه‌های ۹۰ روزه + پرسش‌های جلسه + ارجاع بالینی + متدولوژی (دقت هر نمره و SE) + امضا/مهر/کد اصالت.

---

## ۱۲. الزامات غیرعملکردی
- **کارکرد**: ≤ ۱۲۰ms برای `answer` (P95) روی هاست اشتراکی (CPU 1 core). صفحه اول ≤ ۱.۵ ثانیه.
- **مقیاس**: MVP تا ۲۰۰ مرکز و همزمان ۳۰۰ جلسه (با lockهای سروری و بدون WebSocket). افزایش با شارد کردن بر `center_id`.
- **دقت روان‌سنجی**: SE گزارش‌شده؛ هر نمره با `confidence`.
- **حریم خصوصی**: رمزنگاری داده‌های هویتی (AES-GCM)، retention policy، خروج داده، حذف حساب، رضایت ذخیره‌شده با IP/UA، حذف اثر دیجیتال (Right-to-be-forgotten).
- **پشتیبان‌گیری**: `POST /platform/backup` → SQL dump با `mysqldump` اگر موجود، وگرنه JSON export (per-center + global)، checksum، دانلود.
- **پایش**: `healthz`, `readyz`, `metrics` (صفحه ساده)، لاگ چرخشی در `data/logs`، `error_id` قابل پیگیری.
- **i18n**: فارسی پیش‌فرض (RTL)؛ زیرساخت `locales/{fa,en}.json` برای نسخه ۲.

---

## ۱۳. QA و تست
| نوع | پوشش |
|-----|-------|
| Unit | crypto, scrypt verify, validators, adaptive SE/termination, item selection scoring, band classification, GRM probability, mirror-pair spacing, T-score mapping |
| Integration | installer migrations idempotency, session lifecycle, offline sync dedup, quota atomicity (race test), report snapshotting |
| **Isolation Test** | ۲ مرکز × ۱۵ endpoint → انتظار ۴۰۳/۴۰۴؛ تلاش برای دستکاری `center_id` در body/cookie |
| Psychometric Sim | ۵,۰۰۰ جلسه شبیه‌سازی‌شده با θ شناخته‌شده → MAE، پوشش، تعداد آیتم، SE، recall/precision کشف فیک (L/F/Random) |
| Readability CI | قوانین بخش ۷.۲ روی ۲۵۰ آیتم |
| Security | brute-force, session fixation, CSRF missing/invalid, XSS in stems, IDOR on tokens, rate-limit, header check, path traversal on static |
| Load | 200 همزمان `answer` با wrk-style script (`tools/loadtest.js`) |
| E2E (manual) | چک‌لیست ۴۰ بندی نصب روی cPanel واقعی |

---

## ۱۴. محدوده MVP و فازبندی

**MVP (این تحویل)** ✅: هسته چندمستأجیره، بسته‌ها و مجوزها و سقف‌ها، مراجعان، انتساب + QR + چاپ، ثبت‌نام و رضایت مراجع، موتور تطبیقی NEO (۲۵۰+۴۵ آیتم)، ضدتقلب سه‌لایه، نمره‌گذاری + هنجار + ۳۰ facet، گزارش تحلیلی کامل، پنل مرکز/پلتفرم، ویزارد نصب cPanel، Cron/Scheduler، ایمیپورت/Export، لاگ و مانیتورینگ، تست‌های ایزولاسیون و سایکومتریک، بسته نصبی ZIP.

**v1.1** ⏭: ویرایشگر بانک آیتم برای آزمون‌های جدید (۱۶PF، MBTI-style، SCL-90،CES، دیسک), PDF سمت سرور (HTML→PDF با `pdfkit` + فونت فارسی یا PuppeteerService خارجی)، SMS واقعی، تقویم/نوبت، چندزبانه.

**v2** ⏳: پرتال بیمار (پروفایل تجمعی + مقایسه longitudinal + «تغییر در طول زمان»)، API عمومی وبهوک، تکیه‌گاه به LLMMiddleware برای تفسیر (با Human-in-the-loop)، سازمان‌ها (چند مرکز زیر گروه)، BI، ارجاع‌دهنده (Referrer) پورتال، اپ موبایل، SOC2/ISO27001 track، آزمون‌های گروهی/حضوری با کد ورود، نمره‌گذاری IRT کامل با EM و `cat`، خروجی FHIR.

---

## ۱۵. ریسک‌ها و تصمیم‌های باز
| ریسک | اثر | کاهش |
|------|-----|------|
| نداشتن Passenger در هاست کاربر | عدم امکان اجرا | تست پیش از خرید: چک‌لیست + راهنمای شناسایی + حالت Backup (VPS/Proxy) |
| نسخه Node پایین روی هاست (12) | crash | کد ES2018-safe؛ تست syntax با `--target`؛ چک در ویزارد |
| **اعتبار هنجار ایرانی** | تفسیر غلط | جداول هنجار **قابل ویرایش و نسخه‌دار** + نمایش منبع هنجار در گزارش + هشدار «هنجار بومی‌سازی‌شده نیاز به بازهنجاریابی» |
| کپی‌رایت محتوای NEO | حقوقی | آیتم‌ها **بازنویسی‌شده** (paraphrase) و نه ترجمه تحت‌اللفظی; درج سلب مسئولیت؛ پنل امکان جایگزینی بانک با نسخه رسمی خریداری‌شده (Import) |
| افشای آیتم توسط کاربران | کاهش تمایز | Rotation + Usage stats + retirement workflow |
| گزارش‌های طولانی در موبایل | UX | Pagination + Accordion + چاپ A4 جدا |
| دیرکرد پرداخت بسته | قطعی سرویس | Grace ۷ روزه + قفل‌نرم (فقط خواندن) + اعلان |

---

## ۱۶. ساختار پوشه‌ها (تحویل)

```
xses/
├── README.md                    راهنمای سریع
├── AGENTS.md                    دستورالعمل عامل‌های AI برای توسعه آینده
├── .agents/                     تعریف نقش‌های agent (architect, psychometrician, backend, security, qa, docs)
├── docs/
│   ├── 00-PLAN.md               ← این فایل
│   ├── 01-BLUEPRINT.md          معماری، ERD، دیاگرام جریان، ADRها
│   ├── 02-DB-SCHEMA.md          اسپکی کامل جداول + SQL
│   ├── 03-API-SPEC.md           همه endpoint + مثال‌ها + خطاها
│   ├── 04-NEO-SCORING.md        فرمول‌ها، هنجار، باندها، SE
│   ├── 05-ADAPTIVE-ENGINE.md    شبه‌کد کامل موتور
│   ├── 06-ANTICHEAT.md          مدل تهدید + ماتریس پوشش
│   ├── 07-SECURITY.md           مدل تهدید، OWASP map، حریم خصوصی
│   ├── 08-CPANEL-INSTALL.md     راهنمای نصب تصویری گام‌به‌گام
│   ├── 09-OPERATIONS.md         Cron، باکاپ، عیب‌یابی، ارتقا
│   ├── 10-PSYCHOLOGY-NOTES.md   یادداشت‌های روان‌سنجی + محدودیت‌ها + سلب مسئولیت
│   ├── 11-ROADMAP.md            نسخه‌های آینده
│   └── 12-QA-CHECKLIST.md       چک‌لیست انتشار
├── app/                         ← نرم‌افزار اجرایی (همین داخل ZIP نصبی است)
│   ├── server.js  package.json  .htaccess  node_modules/
│   ├── config/ (app.json, secret.json — نمونه)
│   ├── database/migrations/*.sql  database/seeds/*.js
│   ├── src/{core,http,modules,domain}/…
│   ├── public/{css,js,fonts,img}
│   ├── views/ (توابع HTML)
│   └── data/ (logs, cache, exports — writable)
├── tools/ (build-package.js, readability.js, simulate.js, calibrate.js, loadtest.js)
├── tests/ (*.test.js + runner)
└── dist/ (xses-full.zip, xses-cpanel-install.zip)
```

**دو ZIP نهایی:**
1. `dist/xses-full.zip` — ریپوی کامل: کد + مستندات + blueprint + `.agents/` + تست‌ها + ابزارها + node_modules + راهنماها (برای تیم توسعه).
2. `dist/xses-cpanel-install.zip` — فقط **آماده نصب**: محتوای `app/` + `INSTALL-FA.md` + `INSTALL-FA.pdf`-style HTML + `.htaccess` + node_modules + بانک + ویزارد؛ بدون docs/test/tools (برای آپلود در public_html).

---

## ۱۷. معیارهای پذیرش MVP (Definition of Done)
1. ویزارد نصب روی یک MySQL خالی در ≤ ۳ دقیقه کامل می‌شود و **۲ بار اجرا** آسیب نمی‌زند (idempotent).
2. ادمین پلتفرم می‌تواند مرکز + بسته + اشتراک بسازد؛ مرکز با سقف بسته **در همان لحظه** محدود می‌شود و پیام دقیق می‌گیرد.
3. **هیچ endpoint مرکز A نمی‌تواند داده مرکز B را بخواند** (تست خودکار سبز).
4. منشی QR تولید می‌کند؛ مراجع با موبایل وارد، ثبت‌نام و رضایت، و کل آزمون را بدون بازگشت انجام می‌دهد؛ نتایج در پنل ظرف ۱۰ ثانیه ظاهر می‌شود.
5. گزارش NEO با ۵ دامنه + ۳۰ facet + T + percentile + SE + ۴+ نمایه اعتبار + تفسیر + توصیه + نمودار، قابل چاپ A4 RTL.
6. شبیه‌سازی ۵۰۰۰ جلسه: میانگین آیتم هر جلسه ≤ ۱۷۰ (تطبیقی)، MAE تخمین θ ≤ ۰.۱۵، کشف فیک `L/F/ATT/RND` ≥ ۹۰٪ با False-Positive < ۵٪، هیچ آیتمی بیش از ۷۰٪ بانک مصرف نشود.
7. تقلب محیطی (خروج تب، کپی، devtools، تمام‌صفحه‌نرفتن) در پنل مانیتورینگ با timestamp قابل مشاهده و در `integrity_score` منعکس است.
8. قطعی شبکه تا ۴۵ ثانیه حین آزمون → بدون از دست رفتن پاسخ (تست شبیه‌سازی صف).
9. `node --test tests/` سبز، و `tools/readability.js` بدون خطا روی ۲۵۰ آیتم.
