# XSES · ۰۲ — اسکیمای پایگاه داده

> این فایل را **دستی ویرایش نکنید**: از روی `app/database/migrations/*.sql` (منبع حقیقت) ساخته می‌شود.
> بازتولید: `node tools/gen-schema-doc.js` · اعمال: ویزارد نصب `POST /install/schema` (idempotent)

- موتور: InnoDB، `utf8mb4` / `utf8mb4_unicode_ci` — روی MySQL ۵.۷ و MariaDB ۱۰.۳+ تست‌شده
- تعداد جدول‌ها: **47** در 3 فایل مهاجرت
- ستون‌ها: 641 · کلیدها/ایندکس‌ها: 151 · `ALTER TABLE` بعدی: 0

## قاعده‌های مهاجرت در این پروژه

1. فقط افزودن: `CREATE TABLE IF NOT EXISTS`، ستون جدید با `NULL` یا `DEFAULT` — اجرای دوباره نباید خطا دهد.
2. MySQL قدیمی `ADD COLUMN IF NOT EXISTS` را نمی‌شناسد؛ تا این نسخه هیچ `ALTER` لازم نشده. برای افزودن ستون، فایل مهاجرت تازه بسازید (`004_*.sql`) و قبلش وجود ستون را بررسی کنید.
3. پیشوند ایندکس روی ستون متنی باید **≤ ۱۹۱ نویسه** باشد (محدودیت utf8mb4 در ایندکس ۷۶۷ بایتی).
4. هر جدول کاربردی `center_id` دارد یا از طریق جدول والد به آن می‌رسد؛ کوئری‌های سرویس‌ها از `db.tenant.*` می‌گذرند.
5. ستون‌های `status` رشته‌اند (نه enum) تا افزودن مقدار جدید مهاجرت نخواهد.

## فهرست جدول‌ها

| جدول | فایل | ستون | ایندکس/کلید | توضیح |
| --- | --- | --- | --- | --- |
| `platform_settings` | 001_core.sql | 3 | 1 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `install_meta` | 001_core.sql | 6 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `centers` | 001_core.sql | 25 | 5 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `users` | 001_core.sql | 24 | 5 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `center_staff_invites` | 001_core.sql | 11 | 3 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `sessions` | 001_core.sql | 13 | 4 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `respondent_tokens` | 001_core.sql | 12 | 4 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `audit_log` | 001_core.sql | 12 | 4 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `login_attempts` | 001_core.sql | 5 | 3 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `api_rate_buckets` | 001_core.sql | 3 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `plans` | 001_core.sql | 21 | 3 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `subscriptions` | 001_core.sql | 13 | 3 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `subscription_events` | 001_core.sql | 11 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `plan_tests` | 001_core.sql | 9 | 4 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `invoices` | 001_core.sql | 15 | 4 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `payment_refs` | 001_core.sql | 7 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `usage_counters` | 001_core.sql | 6 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `notifications` | 001_core.sql | 14 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `sms_providers` | 001_core.sql | 13 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `jobs` | 001_core.sql | 9 | 3 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `backup_markers` | 001_core.sql | 8 | 2 | زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری |
| `tests` | 002_assessment.sql | 31 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `test_params` | 002_assessment.sql | 17 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `test_items` | 002_assessment.sql | 26 | 5 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `test_norms` | 002_assessment.sql | 11 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `test_bands` | 002_assessment.sql | 9 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `content_blocks` | 002_assessment.sql | 9 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `report_templates` | 002_assessment.sql | 8 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `clients` | 002_assessment.sql | 32 | 7 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `tags` | 002_assessment.sql | 4 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `client_tag_map` | 002_assessment.sql | 2 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `client_consents` | 002_assessment.sql | 10 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `registrations` | 002_assessment.sql | 12 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `assignments` | 002_assessment.sql | 27 | 7 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `qr_codes` | 002_assessment.sql | 9 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `assessment_sessions` | 002_assessment.sql | 36 | 6 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `session_items` | 002_assessment.sql | 19 | 5 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `session_events` | 002_assessment.sql | 9 | 3 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `monitor_snapshots` | 002_assessment.sql | 9 | 2 | آزمون و بانک آیتم، ارجاع و مراجع، اجرا |
| `scores` | 003_results.sql | 24 | 4 | نتایج، اعتبار، گزارش و منتشرسازی |
| `validity_indices` | 003_results.sql | 12 | 3 | نتایج، اعتبار، گزارش و منتشرسازی |
| `session_summary` | 003_results.sql | 18 | 3 | نتایج، اعتبار، گزارش و منتشرسازی |
| `reports` | 003_results.sql | 30 | 7 | نتایج، اعتبار، گزارش و منتشرسازی |
| `report_reviews` | 003_results.sql | 8 | 2 | نتایج، اعتبار، گزارش و منتشرسازی |
| `report_shares` | 003_results.sql | 13 | 3 | نتایج، اعتبار، گزارش و منتشرسازی |
| `report_verifications` | 003_results.sql | 7 | 2 | نتایج، اعتبار، گزارش و منتشرسازی |
| `client_param_history` | 003_results.sql | 9 | 3 | نتایج، اعتبار، گزارش و منتشرسازی |

---

## زیرساخت: پلتفرم، کاربر، نشست، دسترسی، تجاری  ·  `001_core.sql`

### `platform_settings`


| ستون | تعریف |
| --- | --- |
| `k` | VARCHAR(80) NOT NULL |
| `v` | TEXT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (k),
```

### `install_meta`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `filename` | VARCHAR(160) NOT NULL |
| `kind` | VARCHAR(20) NOT NULL DEFAULT 'migration' |
| `checksum` | CHAR(64) NOT NULL |
| `statements` | INT NOT NULL DEFAULT 0 |
| `applied_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_file (filename),
```

### `centers`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `code` | VARCHAR(20) NOT NULL |
| `slug` | VARCHAR(80) NOT NULL |
| `name` | VARCHAR(160) NOT NULL |
| `legal_name` | VARCHAR(180) NULL |
| `owner_user_id` | INT NULL |
| `phone` | VARCHAR(30) NULL |
| `alt_phone` | VARCHAR(30) NULL |
| `email` | VARCHAR(190) NULL |
| `national_id` | VARCHAR(20) NULL |
| `economic_code` | VARCHAR(30) NULL |
| `reg_no` | VARCHAR(40) NULL |
| `address` | VARCHAR(300) NULL |
| `city` | VARCHAR(80) NULL |
| `province` | VARCHAR(80) NULL |
| `zip` | VARCHAR(15) NULL |
| `timezone` | VARCHAR(40) NOT NULL DEFAULT 'Asia/Tehran' |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'trial' |
| `branding` | MEDIUMTEXT NULL |
| `settings` | MEDIUMTEXT NULL |
| `notes` | VARCHAR(500) NULL |
| `trial_ends_at` | DATETIME NULL |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |
| `deleted_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_center_code (code),
UNIQUE KEY uq_center_slug (slug),
KEY ix_center_status (status, deleted_at),
KEY ix_center_owner (owner_user_id),
```

### `users`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NULL |
| `kind` | VARCHAR(20) NOT NULL DEFAULT 'staff' |
| `role` | VARCHAR(30) NOT NULL |
| `name` | VARCHAR(160) NOT NULL |
| `username` | VARCHAR(120) NULL |
| `email` | VARCHAR(190) NULL |
| `phone_hash` | CHAR(64) NULL |
| `phone_enc` | VARCHAR(255) NULL |
| `password_hash` | VARCHAR(255) NOT NULL |
| `pw_version` | INT NOT NULL DEFAULT 1 |
| `mfa_secret` | VARCHAR(40) NULL |
| `recovery_codes` | MEDIUMTEXT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `failed_count` | INT NOT NULL DEFAULT 0 |
| `locked_until` | DATETIME NULL |
| `last_login_at` | DATETIME NULL |
| `last_ip` | VARCHAR(45) NULL |
| `must_change_password` | TINYINT NOT NULL DEFAULT 0 |
| `created_by` | INT NULL |
| `notes` | VARCHAR(400) NULL |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |
| `deleted_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_user_username (username),
UNIQUE KEY uq_user_email (email),
KEY ix_user_center (center_id, role, status),
KEY ix_user_kind (kind, status),
```

### `center_staff_invites`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `token_hash` | CHAR(64) NOT NULL |
| `name` | VARCHAR(160) NULL |
| `email` | VARCHAR(190) NULL |
| `role` | VARCHAR(30) NOT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'pending' |
| `invited_by` | INT NULL |
| `expires_at` | DATETIME NOT NULL |
| `accepted_at` | DATETIME NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_invite_token (token_hash),
KEY ix_invite_center (center_id, status),
```

### `sessions`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `token_hash` | CHAR(64) NOT NULL |
| `user_id` | INT NOT NULL |
| `center_id` | INT NULL |
| `role` | VARCHAR(30) NULL |
| `ip` | VARCHAR(45) NULL |
| `ua` | VARCHAR(300) NULL |
| `fingerprint` | CHAR(32) NULL |
| `impersonated_by` | INT NULL |
| `created_at` | DATETIME NOT NULL |
| `last_seen_at` | DATETIME NULL |
| `expires_at` | DATETIME NOT NULL |
| `revoked_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_session_token (token_hash),
KEY ix_session_user (user_id, revoked_at),
KEY ix_session_exp (expires_at),
```

### `respondent_tokens`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `token_hash` | CHAR(64) NOT NULL |
| `center_id` | INT NOT NULL |
| `client_id` | INT NULL |
| `assignment_id` | BIGINT NULL |
| `payload_enc` | TEXT NOT NULL |
| `ip` | VARCHAR(45) NULL |
| `ua` | VARCHAR(300) NULL |
| `created_at` | DATETIME NOT NULL |
| `last_seen_at` | DATETIME NULL |
| `expires_at` | DATETIME NOT NULL |
| `revoked_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_resp_token (token_hash),
KEY ix_resp_center (center_id, expires_at),
KEY ix_resp_assign (assignment_id),
```

### `audit_log`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NULL |
| `actor_id` | INT NULL |
| `actor_role` | VARCHAR(30) NULL |
| `action` | VARCHAR(60) NOT NULL |
| `target_type` | VARCHAR(40) NULL |
| `target_id` | VARCHAR(60) NULL |
| `meta` | MEDIUMTEXT NULL |
| `ip` | VARCHAR(45) NULL |
| `ua` | VARCHAR(280) NULL |
| `request_id` | VARCHAR(40) NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_audit_center (center_id, created_at),
KEY ix_audit_actor (actor_id, created_at),
KEY ix_audit_action (action, created_at),
```

### `login_attempts`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `identifier` | CHAR(64) NOT NULL |
| `ip` | VARCHAR(45) NULL |
| `ok` | TINYINT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_la_ident (identifier, created_at, ok),
KEY ix_la_ip (ip, created_at, ok),
```

### `api_rate_buckets`


| ستون | تعریف |
| --- | --- |
| `bucket_key` | VARCHAR(190) NOT NULL |
| `tokens` | INT NOT NULL DEFAULT 0 |
| `updated_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (bucket_key),
KEY ix_bucket_time (updated_at),
```

### `plans`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `code` | VARCHAR(40) NOT NULL |
| `name` | VARCHAR(120) NOT NULL |
| `description` | VARCHAR(500) NULL |
| `price_minor` | BIGINT NOT NULL DEFAULT 0 |
| `setup_minor` | BIGINT NOT NULL DEFAULT 0 |
| `currency` | VARCHAR(10) NOT NULL DEFAULT 'IRT' |
| `billing_period` | VARCHAR(20) NOT NULL DEFAULT 'month' |
| `max_clients_total` | INT NOT NULL DEFAULT 0 |
| `max_clients_per_month` | INT NOT NULL DEFAULT 0 |
| `max_assessments_per_month` | INT NOT NULL DEFAULT 0 |
| `max_concurrent_sessions` | INT NOT NULL DEFAULT 5 |
| `staff_seats` | INT NOT NULL DEFAULT 2 |
| `allow_adaptive` | TINYINT NOT NULL DEFAULT 1 |
| `max_items_cap` | INT NOT NULL DEFAULT 0 |
| `include_reports` | TINYINT NOT NULL DEFAULT 1 |
| `features` | MEDIUMTEXT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `sort` | INT NOT NULL DEFAULT 100 |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_plan_code (code),
KEY ix_plan_status (status, sort),
```

### `subscriptions`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `plan_id` | INT NOT NULL |
| `starts_at` | DATETIME NOT NULL |
| `expires_at` | DATETIME NOT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `seats` | INT NOT NULL DEFAULT 0 |
| `quota_clients` | INT NOT NULL DEFAULT 0 |
| `quota_assessments` | INT NOT NULL DEFAULT 0 |
| `price_paid_minor` | BIGINT NOT NULL DEFAULT 0 |
| `auto_renew` | TINYINT NOT NULL DEFAULT 0 |
| `notes` | VARCHAR(400) NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_sub_center (center_id, status, expires_at),
KEY ix_sub_plan (plan_id),
```

### `subscription_events`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `subscription_id` | INT NULL |
| `center_id` | INT NOT NULL |
| `type` | VARCHAR(20) NOT NULL |
| `kind` | VARCHAR(30) NULL |
| `from_code` | VARCHAR(40) NULL |
| `to_code` | VARCHAR(40) NULL |
| `amount_minor` | BIGINT NOT NULL DEFAULT 0 |
| `meta` | MEDIUMTEXT NULL |
| `created_by` | INT NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_se_center (center_id, created_at),
```

### `plan_tests`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `plan_id` | INT NOT NULL |
| `test_id` | INT NOT NULL |
| `enabled` | TINYINT NOT NULL DEFAULT 1 |
| `min_items` | INT NOT NULL DEFAULT 0 |
| `max_items` | INT NOT NULL DEFAULT 0 |
| `params_override` | MEDIUMTEXT NULL |
| `price_minor` | BIGINT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_plan_test (plan_id, test_id),
KEY ix_pt_plan (plan_id, enabled),
KEY ix_pt_test (test_id, enabled),
```

### `invoices`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `number` | VARCHAR(40) NOT NULL |
| `center_id` | INT NOT NULL |
| `subscription_id` | INT NULL |
| `plan_id` | INT NULL |
| `amount_minor` | BIGINT NOT NULL DEFAULT 0 |
| `discount_minor` | BIGINT NOT NULL DEFAULT 0 |
| `currency` | VARCHAR(10) NOT NULL DEFAULT 'IRT' |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'unpaid' |
| `issue_date` | DATE NULL |
| `due_at` | DATETIME NULL |
| `paid_at` | DATETIME NULL |
| `tracker_id` | VARCHAR(60) NULL |
| `note` | VARCHAR(400) NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_invoice_number (number),
KEY ix_inv_center (center_id, status),
KEY ix_inv_due (due_at, status),
```

### `payment_refs`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `invoice_id` | BIGINT NOT NULL |
| `gateway` | VARCHAR(40) NOT NULL DEFAULT 'manual' |
| `ref` | VARCHAR(80) NULL |
| `amount_minor` | BIGINT NOT NULL DEFAULT 0 |
| `captured_at` | DATETIME NULL |
| `meta` | MEDIUMTEXT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_pay_inv (invoice_id),
```

### `usage_counters`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `period` | CHAR(7) NOT NULL |
| `metric` | VARCHAR(40) NOT NULL |
| `value` | INT NOT NULL DEFAULT 0 |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_usage (center_id, period, metric),
```

### `notifications`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NULL |
| `to_type` | VARCHAR(20) NULL |
| `to` | VARCHAR(190) NULL |
| `channel` | VARCHAR(20) NOT NULL DEFAULT 'inbox' |
| `template` | VARCHAR(60) NULL |
| `subject` | VARCHAR(200) NULL |
| `body` | MEDIUMTEXT NULL |
| `payload` | MEDIUMTEXT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'pending' |
| `error` | VARCHAR(300) NULL |
| `provider_ref` | VARCHAR(120) NULL |
| `sent_at` | DATETIME NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_notif_center (center_id, status, created_at),
```

### `sms_providers`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `provider` | VARCHAR(40) NOT NULL DEFAULT 'none' |
| `api_user_enc` | VARCHAR(255) NULL |
| `api_key_enc` | VARCHAR(255) NULL |
| `api_url` | VARCHAR(300) NULL |
| `sender` | VARCHAR(40) NULL |
| `template_map` | MEDIUMTEXT NULL |
| `enabled` | TINYINT NOT NULL DEFAULT 0 |
| `daily_cap` | INT NOT NULL DEFAULT 200 |
| `sent_today` | INT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_sms_center (center_id),
```

### `jobs`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `kind` | VARCHAR(60) NOT NULL |
| `payload` | MEDIUMTEXT NULL |
| `run_at` | DATETIME NOT NULL |
| `attempts` | INT NOT NULL DEFAULT 0 |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'queued' |
| `last_error` | VARCHAR(400) NULL |
| `created_at` | DATETIME NOT NULL |
| `done_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_job_due (status, run_at),
KEY ix_job_kind (kind, status),
```

### `backup_markers`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NULL |
| `kind` | VARCHAR(30) NOT NULL DEFAULT 'full' |
| `filename` | VARCHAR(200) NOT NULL |
| `bytes` | BIGINT NOT NULL DEFAULT 0 |
| `checksum` | CHAR(64) NULL |
| `created_by` | INT NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_backup_center (center_id, created_at),
```

---

## آزمون و بانک آیتم، ارجاع و مراجع، اجرا  ·  `002_assessment.sql`

### `tests`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `code` | VARCHAR(40) NOT NULL |
| `name` | VARCHAR(180) NOT NULL |
| `subtitle` | VARCHAR(250) NULL |
| `category` | VARCHAR(60) NULL |
| `version` | VARCHAR(20) NOT NULL DEFAULT '1.0' |
| `language` | CHAR(2) NOT NULL DEFAULT 'fa' |
| `scale_type` | VARCHAR(30) NOT NULL DEFAULT 'likert5' |
| `scale_labels` | MEDIUMTEXT NULL |
| `item_count` | INT NOT NULL DEFAULT 0 |
| `param_count` | INT NOT NULL DEFAULT 0 |
| `est_minutes` | INT NOT NULL DEFAULT 30 |
| `min_items` | INT NOT NULL DEFAULT 100 |
| `target_items` | INT NOT NULL DEFAULT 140 |
| `max_items` | INT NOT NULL DEFAULT 295 |
| `mode` | VARCHAR(20) NOT NULL DEFAULT 'adaptive' |
| `scoring_engine` | VARCHAR(40) NOT NULL DEFAULT 'neo-grm' |
| `norms_key` | VARCHAR(60) NOT NULL DEFAULT 'iran-adult-pilot-1.0' |
| `price_minor` | BIGINT NOT NULL DEFAULT 0 |
| `is_public` | TINYINT NOT NULL DEFAULT 0 |
| `requires_prescription` | TINYINT NOT NULL DEFAULT 0 |
| `min_age` | INT NOT NULL DEFAULT 15 |
| `max_age` | INT NOT NULL DEFAULT 90 |
| `description` | MEDIUMTEXT NULL |
| `public_blurb` | VARCHAR(400) NULL |
| `sort` | INT NOT NULL DEFAULT 100 |
| `instructions` | MEDIUMTEXT NULL |
| `rubric` | MEDIUMTEXT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_test_code (code),
KEY ix_test_status (status, category),
```

### `test_params`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `code` | VARCHAR(20) NOT NULL |
| `level` | VARCHAR(12) NOT NULL DEFAULT 'facet' |
| `parent_id` | INT NULL |
| `parent_code` | VARCHAR(20) NULL |
| `name` | VARCHAR(120) NOT NULL |
| `plain` | VARCHAR(180) NULL |
| `color` | VARCHAR(20) NULL |
| `weight` | DECIMAL(5,2) NOT NULL DEFAULT 1.00 |
| `min_items` | INT NOT NULL DEFAULT 3 |
| `max_items` | INT NOT NULL DEFAULT 8 |
| `se_threshold` | DECIMAL(5,3) NOT NULL DEFAULT 0.400 |
| `band_confidence` | DECIMAL(4,3) NOT NULL DEFAULT 0.780 |
| `norm_mean` | DECIMAL(7,2) NULL |
| `norm_sd` | DECIMAL(7,2) NULL |
| `sort` | INT NOT NULL DEFAULT 100 |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_param (test_id, code),
KEY ix_param_test (test_id, level, parent_code),
```

### `test_items`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `code` | VARCHAR(24) NOT NULL |
| `domain` | VARCHAR(10) NULL |
| `facet` | VARCHAR(10) NULL |
| `facet_name` | VARCHAR(120) NULL |
| `stem` | VARCHAR(400) NOT NULL |
| `keying` | TINYINT NOT NULL DEFAULT 1 |
| `a` | DECIMAL(5,3) NOT NULL DEFAULT 1.200 |
| `b` | DECIMAL(5,3) NOT NULL DEFAULT 0.000 |
| `d` | TEXT NULL |
| `loading` | DECIMAL(4,2) NOT NULL DEFAULT 1.00 |
| `reserve` | TINYINT NOT NULL DEFAULT 0 |
| `kind` | VARCHAR(16) NOT NULL DEFAULT 'trait' |
| `scale` | VARCHAR(10) NULL |
| `must_answer` | TINYINT NULL |
| `mirror` | VARCHAR(12) NULL |
| `words` | INT NOT NULL DEFAULT 8 |
| `min_ms` | INT NOT NULL DEFAULT 900 |
| `gloss` | VARCHAR(200) NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `usage_count` | INT NOT NULL DEFAULT 0 |
| `last_used_at` | DATETIME NULL |
| `endorsements` | INT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_item (test_id, code),
KEY ix_item_domain (test_id, domain, kind, status),
KEY ix_item_facet (test_id, facet, status),
KEY ix_item_usage (test_id, usage_count),
```

### `test_norms`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `param_code` | VARCHAR(20) NOT NULL |
| `norm_key` | VARCHAR(60) NOT NULL |
| `gender` | VARCHAR(10) NOT NULL DEFAULT 'all' |
| `age_band` | VARCHAR(20) NOT NULL DEFAULT 'all' |
| `mean` | DECIMAL(8,3) NOT NULL |
| `sd` | DECIMAL(8,3) NOT NULL |
| `n` | INT NOT NULL DEFAULT 0 |
| `source` | VARCHAR(180) NULL |
| `version` | VARCHAR(20) NOT NULL DEFAULT '1.0' |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_norm (test_id, param_code, norm_key, gender, age_band),
KEY ix_norm_key (test_id, norm_key),
```

### `test_bands`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `param_code` | VARCHAR(20) NOT NULL DEFAULT '*' |
| `band_code` | VARCHAR(6) NOT NULL |
| `min_t` | DECIMAL(6,2) NOT NULL |
| `max_t` | DECIMAL(6,2) NOT NULL |
| `label` | VARCHAR(60) NOT NULL |
| `color` | VARCHAR(20) NOT NULL DEFAULT '#64748b' |
| `sort` | INT NOT NULL DEFAULT 100 |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_band (test_id, param_code, band_code),
```

### `content_blocks`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `param_code` | VARCHAR(20) NOT NULL |
| `band_code` | VARCHAR(6) NOT NULL DEFAULT '*' |
| `audience` | VARCHAR(20) NOT NULL DEFAULT 'client' |
| `variant` | TINYINT NOT NULL DEFAULT 0 |
| `field` | VARCHAR(20) NOT NULL DEFAULT 'body' |
| `body` | MEDIUMTEXT NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_block (test_id, param_code, band_code, audience, field, variant),
KEY ix_block_param (test_id, param_code),
```

### `report_templates`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `test_id` | INT NOT NULL |
| `code` | VARCHAR(40) NOT NULL |
| `name` | VARCHAR(140) NOT NULL |
| `audience` | VARCHAR(20) NOT NULL DEFAULT 'client' |
| `sections` | MEDIUMTEXT NULL |
| `is_default` | TINYINT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_tpl (test_id, code),
```

### `clients`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `code` | VARCHAR(20) NOT NULL |
| `first_name` | VARCHAR(80) NOT NULL |
| `last_name` | VARCHAR(120) NOT NULL |
| `father_name` | VARCHAR(80) NULL |
| `gender` | VARCHAR(10) NOT NULL DEFAULT 'unknown' |
| `dob` | DATE NULL |
| `birth_year` | SMALLINT NULL |
| `age` | SMALLINT NULL |
| `national_hash` | CHAR(64) NULL |
| `national_enc` | VARCHAR(255) NULL |
| `national_last4` | CHAR(4) NULL |
| `phone_hash` | CHAR(64) NULL |
| `phone_enc` | VARCHAR(255) NULL |
| `email` | VARCHAR(190) NULL |
| `education` | VARCHAR(40) NULL |
| `occupation` | VARCHAR(120) NULL |
| `marital` | VARCHAR(20) NULL |
| `city` | VARCHAR(80) NULL |
| `address` | VARCHAR(300) NULL |
| `source` | VARCHAR(80) NULL |
| `purpose` | VARCHAR(300) NULL |
| `tags` | MEDIUMTEXT NULL |
| `notes` | MEDIUMTEXT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'active' |
| `assessment_count` | INT NOT NULL DEFAULT 0 |
| `last_session_at` | DATETIME NULL |
| `created_by` | INT NULL |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |
| `deleted_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_client_code (center_id, code),
UNIQUE KEY uq_client_national (center_id, national_hash),
KEY ix_client_name (center_id, last_name, first_name),
KEY ix_client_phone (center_id, phone_hash),
KEY ix_client_status (center_id, status, deleted_at),
KEY ix_client_last (center_id, last_session_at),
```

### `tags`


| ستون | تعریف |
| --- | --- |
| `id` | INT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `name` | VARCHAR(60) NOT NULL |
| `color` | VARCHAR(20) NOT NULL DEFAULT '#6366f1' |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_tag (center_id, name),
```

### `client_tag_map`


| ستون | تعریف |
| --- | --- |
| `client_id` | BIGINT NOT NULL |
| `tag_id` | INT NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (client_id, tag_id),
KEY ix_ct_tag (tag_id),
```

### `client_consents`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NULL |
| `assignment_id` | BIGINT NULL |
| `version` | VARCHAR(20) NOT NULL |
| `scope` | MEDIUMTEXT NULL |
| `signature_text` | VARCHAR(120) NULL |
| `ip` | VARCHAR(45) NULL |
| `ua` | VARCHAR(300) NULL |
| `signed_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_consent_client (center_id, client_id, signed_at),
```

### `registrations`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NULL |
| `phone_hash` | CHAR(64) NULL |
| `national_hash` | CHAR(64) NULL |
| `name` | VARCHAR(160) NULL |
| `password_hash` | VARCHAR(255) NULL |
| `verify_fail_count` | INT NOT NULL DEFAULT 0 |
| `last_ip` | VARCHAR(45) NULL |
| `device_fp` | CHAR(32) NULL |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_reg_phone (center_id, phone_hash),
KEY ix_reg_client (center_id, client_id),
```

### `assignments`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `code` | VARCHAR(24) NOT NULL |
| `client_id` | BIGINT NOT NULL |
| `test_id` | INT NOT NULL |
| `test_code` | VARCHAR(40) NOT NULL |
| `assigned_by` | INT NULL |
| `mode` | VARCHAR(20) NOT NULL DEFAULT 'adaptive' |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'pending' |
| `token_hash` | CHAR(64) NOT NULL |
| `token_prefix` | CHAR(6) NOT NULL |
| `token_clear` | VARCHAR(30) NULL |
| `otp_hash` | CHAR(64) NULL |
| `otp_reveal` | VARCHAR(120) NULL |
| `otp_plain` | VARCHAR(10) NULL |
| `otp_attempts` | INT NOT NULL DEFAULT 0 |
| `verify_last4` | TINYINT NOT NULL DEFAULT 1 |
| `due_at` | DATETIME NULL |
| `expires_at` | DATETIME NULL |
| `note` | VARCHAR(400) NULL |
| `instructions_extra` | MEDIUMTEXT NULL |
| `scans` | INT NOT NULL DEFAULT 0 |
| `used_at` | DATETIME NULL |
| `meta` | MEDIUMTEXT NULL |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |
| `cancelled_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_assign_token (token_hash),
UNIQUE KEY uq_assign_code (center_id, code),
KEY ix_assign_client (center_id, client_id, created_at),
KEY ix_assign_status (center_id, status, created_at),
KEY ix_assign_test (center_id, test_code),
KEY ix_assign_prefix (token_prefix),
```

### `qr_codes`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `assignment_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `kind` | VARCHAR(20) NOT NULL DEFAULT 'screen' |
| `target_url` | VARCHAR(300) NOT NULL |
| `svg` | MEDIUMTEXT NULL |
| `expires_at` | DATETIME NULL |
| `scans` | INT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_qr_assign (assignment_id, kind),
```

### `assessment_sessions`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `code` | VARCHAR(24) NOT NULL |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NOT NULL |
| `assignment_id` | BIGINT NULL |
| `test_id` | INT NOT NULL |
| `test_code` | VARCHAR(40) NOT NULL |
| `mode` | VARCHAR(20) NOT NULL DEFAULT 'adaptive' |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'started' |
| `items_asked` | INT NOT NULL DEFAULT 0 |
| `trait_items` | INT NOT NULL DEFAULT 0 |
| `validity_items` | INT NOT NULL DEFAULT 0 |
| `current_seq` | INT NOT NULL DEFAULT 0 |
| `pending_item` | VARCHAR(24) NULL |
| `pending_hash` | CHAR(64) NULL |
| `chain_hash` | CHAR(64) NULL |
| `session_key_hash` | CHAR(64) NULL |
| `engine_state` | MEDIUMTEXT NULL |
| `started_at` | DATETIME NOT NULL |
| `last_activity_at` | DATETIME NOT NULL |
| `completed_at` | DATETIME NULL |
| `duration_ms` | BIGINT NOT NULL DEFAULT 0 |
| `ip` | VARCHAR(45) NULL |
| `ua` | VARCHAR(300) NULL |
| `device_fp` | CHAR(32) NULL |
| `screen` | MEDIUMTEXT NULL |
| `locale` | VARCHAR(20) NULL |
| `tz_offset` | SMALLINT NULL |
| `events_count` | INT NOT NULL DEFAULT 0 |
| `integrity_score` | INT NOT NULL DEFAULT 100 |
| `integrity_verdict` | VARCHAR(30) NULL |
| `validity_score` | INT NOT NULL DEFAULT 100 |
| `flags` | MEDIUMTEXT NULL |
| `termination_reason` | VARCHAR(60) NULL |
| `terminate_note` | VARCHAR(300) NULL |
| `resumed_count` | INT NOT NULL DEFAULT 0 |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_sess_code (center_id, code),
KEY ix_sess_center (center_id, status, last_activity_at),
KEY ix_sess_client (center_id, client_id),
KEY ix_sess_assign (assignment_id),
KEY ix_sess_started (started_at),
```

### `session_items`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `session_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `seq` | INT NOT NULL |
| `item_id` | BIGINT NULL |
| `item_code` | VARCHAR(24) NOT NULL |
| `domain` | VARCHAR(10) NULL |
| `facet` | VARCHAR(10) NULL |
| `kind` | VARCHAR(16) NOT NULL DEFAULT 'trait' |
| `scale` | VARCHAR(10) NULL |
| `value` | TINYINT NULL |
| `scored` | TINYINT NULL |
| `rt_ms` | INT NULL |
| `shown_at` | DATETIME NULL |
| `answered_at` | DATETIME NULL |
| `client_ts` | BIGINT NULL |
| `hmac` | CHAR(64) NULL |
| `flagged` | VARCHAR(40) NULL |
| `source` | VARCHAR(16) NOT NULL DEFAULT 'online' |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_seq (session_id, seq),
KEY ix_si_center (center_id, session_id),
KEY ix_si_item (item_code),
KEY ix_si_domain (session_id, domain, kind),
```

### `session_events`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `session_id` | BIGINT NULL |
| `center_id` | INT NOT NULL |
| `seq` | INT NOT NULL DEFAULT 0 |
| `type` | VARCHAR(30) NOT NULL |
| `severity` | TINYINT NOT NULL DEFAULT 1 |
| `meta` | MEDIUMTEXT NULL |
| `client_ts` | BIGINT NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_ev_session (session_id, created_at),
KEY ix_ev_type (center_id, type, created_at),
```

### `monitor_snapshots`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `session_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `progress` | DECIMAL(5,2) NOT NULL DEFAULT 0 |
| `items` | INT NOT NULL DEFAULT 0 |
| `risk` | INT NOT NULL DEFAULT 0 |
| `events` | MEDIUMTEXT NULL |
| `latency_ms` | INT NULL |
| `ts` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_mon_sess (session_id, ts),
```

---

## نتایج، اعتبار، گزارش و منتشرسازی  ·  `003_results.sql`

### `scores`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `session_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NULL |
| `test_id` | INT NULL |
| `param` | VARCHAR(10) NOT NULL |
| `level` | VARCHAR(12) NOT NULL DEFAULT 'facet' |
| `raw` | INT NULL |
| `raw_projected` | DECIMAL(8,2) NULL |
| `raw_max` | INT NULL |
| `n_items` | INT NOT NULL DEFAULT 0 |
| `theta` | DECIMAL(7,4) NULL |
| `se` | DECIMAL(6,4) NULL |
| `T` | DECIMAL(6,2) NULL |
| `T_classical` | DECIMAL(6,2) NULL |
| `percentile` | DECIMAL(6,2) NULL |
| `band` | VARCHAR(6) NULL |
| `confidence` | VARCHAR(12) NULL |
| `stop_reason` | VARCHAR(40) NULL |
| `boundary` | TINYINT NOT NULL DEFAULT 0 |
| `usable` | TINYINT NOT NULL DEFAULT 1 |
| `divergence` | DECIMAL(6,2) NULL |
| `reliability` | DECIMAL(5,3) NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_score (session_id, param),
KEY ix_score_center (center_id, param, T),
KEY ix_score_client (client_id, param),
```

### `validity_indices`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `session_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `scale` | VARCHAR(10) NOT NULL |
| `label` | VARCHAR(160) NULL |
| `value` | DECIMAL(10,2) NULL |
| `unit` | VARCHAR(60) NULL |
| `t` | DECIMAL(6,2) NULL |
| `verdict` | VARCHAR(10) NOT NULL DEFAULT 'na' |
| `weight` | DECIMAL(4,2) NOT NULL DEFAULT 1.00 |
| `detail` | MEDIUMTEXT NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_vi (session_id, scale),
KEY ix_vi_center (center_id, scale, verdict),
```

### `session_summary`


| ستون | تعریف |
| --- | --- |
| `session_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NOT NULL |
| `test_code` | VARCHAR(40) NOT NULL |
| `mode` | VARCHAR(20) NULL |
| `items_total` | INT NOT NULL DEFAULT 0 |
| `items_trait` | INT NOT NULL DEFAULT 0 |
| `items_validity` | INT NOT NULL DEFAULT 0 |
| `mean_T` | DECIMAL(6,2) NULL |
| `max_domain` | VARCHAR(10) NULL |
| `min_domain` | VARCHAR(10) NULL |
| `integrity_score` | INT NOT NULL DEFAULT 100 |
| `integrity_verdict` | VARCHAR(30) NULL |
| `validity_score` | INT NOT NULL DEFAULT 100 |
| `duration_ms` | BIGINT NOT NULL DEFAULT 0 |
| `events_count` | INT NOT NULL DEFAULT 0 |
| `completed_at` | DATETIME NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (session_id),
KEY ix_ss_center (center_id, completed_at),
KEY ix_ss_client (client_id),
```

### `reports`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `code` | VARCHAR(24) NOT NULL |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NOT NULL |
| `session_id` | BIGINT NOT NULL |
| `test_id` | INT NULL |
| `test_code` | VARCHAR(40) NOT NULL |
| `status` | VARCHAR(20) NOT NULL DEFAULT 'needs_review' |
| `version` | INT NOT NULL DEFAULT 1 |
| `prev_report_id` | BIGINT NULL |
| `data` | LONGTEXT NULL |
| `digest` | CHAR(16) NULL |
| `headline` | VARCHAR(400) NULL |
| `one_line` | VARCHAR(300) NULL |
| `mean_T` | DECIMAL(6,2) NULL |
| `integrity_verdict` | VARCHAR(30) NULL |
| `validity_score` | INT NOT NULL DEFAULT 100 |
| `created_by` | INT NULL |
| `reviewed_by` | INT NULL |
| `reviewed_at` | DATETIME NULL |
| `reviewer_note` | MEDIUMTEXT NULL |
| `published_by` | INT NULL |
| `published_at` | DATETIME NULL |
| `void_reason` | VARCHAR(300) NULL |
| `share_token` | CHAR(24) NULL |
| `share_expires_at` | DATETIME NULL |
| `views` | INT NOT NULL DEFAULT 0 |
| `downloads` | INT NOT NULL DEFAULT 0 |
| `created_at` | DATETIME NOT NULL |
| `updated_at` | DATETIME NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_report_code (code),
UNIQUE KEY uq_report_session (session_id, version),
KEY ix_rep_center (center_id, status, created_at),
KEY ix_rep_client (client_id, created_at),
KEY ix_rep_share (share_token),
KEY ix_rep_queue (center_id, integrity_verdict, status),
```

### `report_reviews`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `report_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `reviewer_id` | INT NOT NULL |
| `action` | VARCHAR(20) NOT NULL |
| `note` | MEDIUMTEXT NULL |
| `edits` | MEDIUMTEXT NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_rr_report (report_id, created_at),
```

### `report_shares`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `report_id` | BIGINT NOT NULL |
| `center_id` | INT NOT NULL |
| `token` | CHAR(24) NOT NULL |
| `label` | VARCHAR(120) NULL |
| `pin` | VARCHAR(8) NULL |
| `expires_at` | DATETIME NULL |
| `allow_download` | TINYINT NOT NULL DEFAULT 1 |
| `watermark` | TINYINT NOT NULL DEFAULT 1 |
| `views` | INT NOT NULL DEFAULT 0 |
| `last_ip` | VARCHAR(45) NULL |
| `revoked_at` | DATETIME NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_share_token (token),
KEY ix_share_rep (report_id),
```

### `report_verifications`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `report_code` | VARCHAR(24) NOT NULL |
| `center_code` | VARCHAR(20) NULL |
| `digest` | CHAR(16) NULL |
| `result` | VARCHAR(20) NOT NULL DEFAULT 'unknown' |
| `ip` | VARCHAR(45) NULL |
| `created_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
KEY ix_verify_code (report_code, created_at),
```

### `client_param_history`


| ستون | تعریف |
| --- | --- |
| `id` | BIGINT NOT NULL AUTO_INCREMENT |
| `center_id` | INT NOT NULL |
| `client_id` | BIGINT NOT NULL |
| `param` | VARCHAR(10) NOT NULL |
| `T` | DECIMAL(6,2) NOT NULL |
| `se` | DECIMAL(6,4) NULL |
| `band` | VARCHAR(6) NULL |
| `session_id` | BIGINT NOT NULL |
| `measured_at` | DATETIME NOT NULL |

کلیدها و ایندکس‌ها:

```sql
PRIMARY KEY (id),
UNIQUE KEY uq_cph (client_id, param, session_id),
KEY ix_cph_client (center_id, client_id, param, measured_at),
```

---

## SQL کامل

متن دقیق هر فایل مهاجرت، همان‌که اجرا می‌شود:

<details><summary><code>app/database/migrations/001_core.sql</code> — 374 خط</summary>

```sql
-- ===========================================================================
-- XSES 1.0 · migration 001 · platform core (tenancy, identity, billing meta)
-- charset utf8mb4 · engine InnoDB · MySQL 5.7+/MariaDB 10.2+ compatible
-- ===========================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS platform_settings (
  k VARCHAR(80) NOT NULL,
  v TEXT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS install_meta (
  id INT NOT NULL AUTO_INCREMENT,
  filename VARCHAR(160) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'migration',
  checksum CHAR(64) NOT NULL,
  statements INT NOT NULL DEFAULT 0,
  applied_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_file (filename)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS centers (
  id INT NOT NULL AUTO_INCREMENT,
  code VARCHAR(20) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  name VARCHAR(160) NOT NULL,
  legal_name VARCHAR(180) NULL,
  owner_user_id INT NULL,
  phone VARCHAR(30) NULL,
  alt_phone VARCHAR(30) NULL,
  email VARCHAR(190) NULL,
  national_id VARCHAR(20) NULL,
  economic_code VARCHAR(30) NULL,
  reg_no VARCHAR(40) NULL,
  address VARCHAR(300) NULL,
  city VARCHAR(80) NULL,
  province VARCHAR(80) NULL,
  zip VARCHAR(15) NULL,
  timezone VARCHAR(40) NOT NULL DEFAULT 'Asia/Tehran',
  status VARCHAR(20) NOT NULL DEFAULT 'trial',
  branding MEDIUMTEXT NULL,
  settings MEDIUMTEXT NULL,
  notes VARCHAR(500) NULL,
  trial_ends_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_center_code (code),
  UNIQUE KEY uq_center_slug (slug),
  KEY ix_center_status (status, deleted_at),
  KEY ix_center_owner (owner_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT NOT NULL AUTO_INCREMENT,
  center_id INT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'staff',
  role VARCHAR(30) NOT NULL,
  name VARCHAR(160) NOT NULL,
  username VARCHAR(120) NULL,
  email VARCHAR(190) NULL,
  phone_hash CHAR(64) NULL,
  phone_enc VARCHAR(255) NULL,
  password_hash VARCHAR(255) NOT NULL,
  pw_version INT NOT NULL DEFAULT 1,
  mfa_secret VARCHAR(40) NULL,
  recovery_codes MEDIUMTEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  failed_count INT NOT NULL DEFAULT 0,
  locked_until DATETIME NULL,
  last_login_at DATETIME NULL,
  last_ip VARCHAR(45) NULL,
  must_change_password TINYINT NOT NULL DEFAULT 0,
  created_by INT NULL,
  notes VARCHAR(400) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_username (username),
  UNIQUE KEY uq_user_email (email),
  KEY ix_user_center (center_id, role, status),
  KEY ix_user_kind (kind, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS center_staff_invites (
  id INT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL,
  name VARCHAR(160) NULL,
  email VARCHAR(190) NULL,
  role VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  invited_by INT NULL,
  expires_at DATETIME NOT NULL,
  accepted_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invite_token (token_hash),
  KEY ix_invite_center (center_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) NOT NULL,
  user_id INT NOT NULL,
  center_id INT NULL,
  role VARCHAR(30) NULL,
  ip VARCHAR(45) NULL,
  ua VARCHAR(300) NULL,
  fingerprint CHAR(32) NULL,
  impersonated_by INT NULL,
  created_at DATETIME NOT NULL,
  last_seen_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_session_token (token_hash),
  KEY ix_session_user (user_id, revoked_at),
  KEY ix_session_exp (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS respondent_tokens (
  id BIGINT NOT NULL AUTO_INCREMENT,
  token_hash CHAR(64) NOT NULL,
  center_id INT NOT NULL,
  client_id INT NULL,
  assignment_id BIGINT NULL,
  payload_enc TEXT NOT NULL,
  ip VARCHAR(45) NULL,
  ua VARCHAR(300) NULL,
  created_at DATETIME NOT NULL,
  last_seen_at DATETIME NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_resp_token (token_hash),
  KEY ix_resp_center (center_id, expires_at),
  KEY ix_resp_assign (assignment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NULL,
  actor_id INT NULL,
  actor_role VARCHAR(30) NULL,
  action VARCHAR(60) NOT NULL,
  target_type VARCHAR(40) NULL,
  target_id VARCHAR(60) NULL,
  meta MEDIUMTEXT NULL,
  ip VARCHAR(45) NULL,
  ua VARCHAR(280) NULL,
  request_id VARCHAR(40) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_audit_center (center_id, created_at),
  KEY ix_audit_actor (actor_id, created_at),
  KEY ix_audit_action (action, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS login_attempts (
  id BIGINT NOT NULL AUTO_INCREMENT,
  identifier CHAR(64) NOT NULL,
  ip VARCHAR(45) NULL,
  ok TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_la_ident (identifier, created_at, ok),
  KEY ix_la_ip (ip, created_at, ok)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS api_rate_buckets (
  bucket_key VARCHAR(190) NOT NULL,
  tokens INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (bucket_key),
  KEY ix_bucket_time (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------- plans / billing ---------------------------

CREATE TABLE IF NOT EXISTS plans (
  id INT NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  price_minor BIGINT NOT NULL DEFAULT 0,
  setup_minor BIGINT NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'IRT',
  billing_period VARCHAR(20) NOT NULL DEFAULT 'month',
  max_clients_total INT NOT NULL DEFAULT 0,
  max_clients_per_month INT NOT NULL DEFAULT 0,
  max_assessments_per_month INT NOT NULL DEFAULT 0,
  max_concurrent_sessions INT NOT NULL DEFAULT 5,
  staff_seats INT NOT NULL DEFAULT 2,
  allow_adaptive TINYINT NOT NULL DEFAULT 1,
  max_items_cap INT NOT NULL DEFAULT 0,
  include_reports TINYINT NOT NULL DEFAULT 1,
  features MEDIUMTEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  sort INT NOT NULL DEFAULT 100,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plan_code (code),
  KEY ix_plan_status (status, sort)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscriptions (
  id INT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  plan_id INT NOT NULL,
  starts_at DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  seats INT NOT NULL DEFAULT 0,
  quota_clients INT NOT NULL DEFAULT 0,
  quota_assessments INT NOT NULL DEFAULT 0,
  price_paid_minor BIGINT NOT NULL DEFAULT 0,
  auto_renew TINYINT NOT NULL DEFAULT 0,
  notes VARCHAR(400) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_sub_center (center_id, status, expires_at),
  KEY ix_sub_plan (plan_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS subscription_events (
  id BIGINT NOT NULL AUTO_INCREMENT,
  subscription_id INT NULL,
  center_id INT NOT NULL,
  type VARCHAR(20) NOT NULL,
  kind VARCHAR(30) NULL,
  from_code VARCHAR(40) NULL,
  to_code VARCHAR(40) NULL,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  meta MEDIUMTEXT NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_se_center (center_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS plan_tests (
  id INT NOT NULL AUTO_INCREMENT,
  plan_id INT NOT NULL,
  test_id INT NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  min_items INT NOT NULL DEFAULT 0,
  max_items INT NOT NULL DEFAULT 0,
  params_override MEDIUMTEXT NULL,
  price_minor BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_plan_test (plan_id, test_id),
  KEY ix_pt_plan (plan_id, enabled),
  KEY ix_pt_test (test_id, enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS invoices (
  id BIGINT NOT NULL AUTO_INCREMENT,
  number VARCHAR(40) NOT NULL,
  center_id INT NOT NULL,
  subscription_id INT NULL,
  plan_id INT NULL,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  discount_minor BIGINT NOT NULL DEFAULT 0,
  currency VARCHAR(10) NOT NULL DEFAULT 'IRT',
  status VARCHAR(20) NOT NULL DEFAULT 'unpaid',
  issue_date DATE NULL,
  due_at DATETIME NULL,
  paid_at DATETIME NULL,
  tracker_id VARCHAR(60) NULL,
  note VARCHAR(400) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_invoice_number (number),
  KEY ix_inv_center (center_id, status),
  KEY ix_inv_due (due_at, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_refs (
  id BIGINT NOT NULL AUTO_INCREMENT,
  invoice_id BIGINT NOT NULL,
  gateway VARCHAR(40) NOT NULL DEFAULT 'manual',
  ref VARCHAR(80) NULL,
  amount_minor BIGINT NOT NULL DEFAULT 0,
  captured_at DATETIME NULL,
  meta MEDIUMTEXT NULL,
  PRIMARY KEY (id),
  KEY ix_pay_inv (invoice_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS usage_counters (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  period CHAR(7) NOT NULL,
  metric VARCHAR(40) NOT NULL,
  value INT NOT NULL DEFAULT 0,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_usage (center_id, period, metric)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notifications (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NULL,
  to_type VARCHAR(20) NULL,
  to VARCHAR(190) NULL,
  channel VARCHAR(20) NOT NULL DEFAULT 'inbox',
  template VARCHAR(60) NULL,
  subject VARCHAR(200) NULL,
  body MEDIUMTEXT NULL,
  payload MEDIUMTEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  error VARCHAR(300) NULL,
  provider_ref VARCHAR(120) NULL,
  sent_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_notif_center (center_id, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sms_providers (
  id INT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'none',
  api_user_enc VARCHAR(255) NULL,
  api_key_enc VARCHAR(255) NULL,
  api_url VARCHAR(300) NULL,
  sender VARCHAR(40) NULL,
  template_map MEDIUMTEXT NULL,
  enabled TINYINT NOT NULL DEFAULT 0,
  daily_cap INT NOT NULL DEFAULT 200,
  sent_today INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sms_center (center_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS jobs (
  id BIGINT NOT NULL AUTO_INCREMENT,
  kind VARCHAR(60) NOT NULL,
  payload MEDIUMTEXT NULL,
  run_at DATETIME NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  last_error VARCHAR(400) NULL,
  created_at DATETIME NOT NULL,
  done_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY ix_job_due (status, run_at),
  KEY ix_job_kind (kind, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS backup_markers (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NULL,
  kind VARCHAR(30) NOT NULL DEFAULT 'full',
  filename VARCHAR(200) NOT NULL,
  bytes BIGINT NOT NULL DEFAULT 0,
  checksum CHAR(64) NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_backup_center (center_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

</details>

<details><summary><code>app/database/migrations/002_assessment.sql</code> — 408 خط</summary>

```sql
-- ===========================================================================
-- XSES 1.0 · migration 002 · assessment catalog, clients, execution sessions
-- ===========================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS tests (
  id INT NOT NULL AUTO_INCREMENT,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  subtitle VARCHAR(250) NULL,
  category VARCHAR(60) NULL,
  version VARCHAR(20) NOT NULL DEFAULT '1.0',
  language CHAR(2) NOT NULL DEFAULT 'fa',
  scale_type VARCHAR(30) NOT NULL DEFAULT 'likert5',
  scale_labels MEDIUMTEXT NULL,
  item_count INT NOT NULL DEFAULT 0,
  param_count INT NOT NULL DEFAULT 0,
  est_minutes INT NOT NULL DEFAULT 30,
  min_items INT NOT NULL DEFAULT 100,
  target_items INT NOT NULL DEFAULT 140,
  max_items INT NOT NULL DEFAULT 295,
  mode VARCHAR(20) NOT NULL DEFAULT 'adaptive',
  scoring_engine VARCHAR(40) NOT NULL DEFAULT 'neo-grm',
  norms_key VARCHAR(60) NOT NULL DEFAULT 'iran-adult-pilot-1.0',
  price_minor BIGINT NOT NULL DEFAULT 0,
  is_public TINYINT NOT NULL DEFAULT 0,
  requires_prescription TINYINT NOT NULL DEFAULT 0,
  min_age INT NOT NULL DEFAULT 15,
  max_age INT NOT NULL DEFAULT 90,
  description MEDIUMTEXT NULL,
  public_blurb VARCHAR(400) NULL,
  sort INT NOT NULL DEFAULT 100,
  instructions MEDIUMTEXT NULL,
  rubric MEDIUMTEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_test_code (code),
  KEY ix_test_status (status, category)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS test_params (
  id INT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  code VARCHAR(20) NOT NULL,
  level VARCHAR(12) NOT NULL DEFAULT 'facet',
  parent_id INT NULL,
  parent_code VARCHAR(20) NULL,
  name VARCHAR(120) NOT NULL,
  plain VARCHAR(180) NULL,
  color VARCHAR(20) NULL,
  weight DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  min_items INT NOT NULL DEFAULT 3,
  max_items INT NOT NULL DEFAULT 8,
  se_threshold DECIMAL(5,3) NOT NULL DEFAULT 0.400,
  band_confidence DECIMAL(4,3) NOT NULL DEFAULT 0.780,
  norm_mean DECIMAL(7,2) NULL,
  norm_sd DECIMAL(7,2) NULL,
  sort INT NOT NULL DEFAULT 100,
  PRIMARY KEY (id),
  UNIQUE KEY uq_param (test_id, code),
  KEY ix_param_test (test_id, level, parent_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS test_items (
  id BIGINT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  code VARCHAR(24) NOT NULL,
  domain VARCHAR(10) NULL,
  facet VARCHAR(10) NULL,
  facet_name VARCHAR(120) NULL,
  stem VARCHAR(400) NOT NULL,
  keying TINYINT NOT NULL DEFAULT 1,
  a DECIMAL(5,3) NOT NULL DEFAULT 1.200,
  b DECIMAL(5,3) NOT NULL DEFAULT 0.000,
  d TEXT NULL,
  loading DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  reserve TINYINT NOT NULL DEFAULT 0,
  kind VARCHAR(16) NOT NULL DEFAULT 'trait',
  scale VARCHAR(10) NULL,
  must_answer TINYINT NULL,
  mirror VARCHAR(12) NULL,
  words INT NOT NULL DEFAULT 8,
  min_ms INT NOT NULL DEFAULT 900,
  gloss VARCHAR(200) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  usage_count INT NOT NULL DEFAULT 0,
  last_used_at DATETIME NULL,
  endorsements INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_item (test_id, code),
  KEY ix_item_domain (test_id, domain, kind, status),
  KEY ix_item_facet (test_id, facet, status),
  KEY ix_item_usage (test_id, usage_count)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS test_norms (
  id INT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  param_code VARCHAR(20) NOT NULL,
  norm_key VARCHAR(60) NOT NULL,
  gender VARCHAR(10) NOT NULL DEFAULT 'all',
  age_band VARCHAR(20) NOT NULL DEFAULT 'all',
  mean DECIMAL(8,3) NOT NULL,
  sd DECIMAL(8,3) NOT NULL,
  n INT NOT NULL DEFAULT 0,
  source VARCHAR(180) NULL,
  version VARCHAR(20) NOT NULL DEFAULT '1.0',
  PRIMARY KEY (id),
  UNIQUE KEY uq_norm (test_id, param_code, norm_key, gender, age_band),
  KEY ix_norm_key (test_id, norm_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS test_bands (
  id INT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  param_code VARCHAR(20) NOT NULL DEFAULT '*',
  band_code VARCHAR(6) NOT NULL,
  min_t DECIMAL(6,2) NOT NULL,
  max_t DECIMAL(6,2) NOT NULL,
  label VARCHAR(60) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT '#64748b',
  sort INT NOT NULL DEFAULT 100,
  PRIMARY KEY (id),
  UNIQUE KEY uq_band (test_id, param_code, band_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS content_blocks (
  id INT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  param_code VARCHAR(20) NOT NULL,
  band_code VARCHAR(6) NOT NULL DEFAULT '*',
  audience VARCHAR(20) NOT NULL DEFAULT 'client',
  variant TINYINT NOT NULL DEFAULT 0,
  field VARCHAR(20) NOT NULL DEFAULT 'body',
  body MEDIUMTEXT NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_block (test_id, param_code, band_code, audience, field, variant),
  KEY ix_block_param (test_id, param_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_templates (
  id INT NOT NULL AUTO_INCREMENT,
  test_id INT NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(140) NOT NULL,
  audience VARCHAR(20) NOT NULL DEFAULT 'client',
  sections MEDIUMTEXT NULL,
  is_default TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tpl (test_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------- clients ---------------------------------

CREATE TABLE IF NOT EXISTS clients (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  code VARCHAR(20) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(120) NOT NULL,
  father_name VARCHAR(80) NULL,
  gender VARCHAR(10) NOT NULL DEFAULT 'unknown',
  dob DATE NULL,
  birth_year SMALLINT NULL,
  age SMALLINT NULL,
  national_hash CHAR(64) NULL,
  national_enc VARCHAR(255) NULL,
  national_last4 CHAR(4) NULL,
  phone_hash CHAR(64) NULL,
  phone_enc VARCHAR(255) NULL,
  email VARCHAR(190) NULL,
  education VARCHAR(40) NULL,
  occupation VARCHAR(120) NULL,
  marital VARCHAR(20) NULL,
  city VARCHAR(80) NULL,
  address VARCHAR(300) NULL,
  source VARCHAR(80) NULL,
  purpose VARCHAR(300) NULL,
  tags MEDIUMTEXT NULL,
  notes MEDIUMTEXT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  assessment_count INT NOT NULL DEFAULT 0,
  last_session_at DATETIME NULL,
  created_by INT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  deleted_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_client_code (center_id, code),
  UNIQUE KEY uq_client_national (center_id, national_hash),
  KEY ix_client_name (center_id, last_name, first_name),
  KEY ix_client_phone (center_id, phone_hash),
  KEY ix_client_status (center_id, status, deleted_at),
  KEY ix_client_last (center_id, last_session_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tags (
  id INT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  name VARCHAR(60) NOT NULL,
  color VARCHAR(20) NOT NULL DEFAULT '#6366f1',
  PRIMARY KEY (id),
  UNIQUE KEY uq_tag (center_id, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS client_tag_map (
  client_id BIGINT NOT NULL,
  tag_id INT NOT NULL,
  PRIMARY KEY (client_id, tag_id),
  KEY ix_ct_tag (tag_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS client_consents (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  client_id BIGINT NULL,
  assignment_id BIGINT NULL,
  version VARCHAR(20) NOT NULL,
  scope MEDIUMTEXT NULL,
  signature_text VARCHAR(120) NULL,
  ip VARCHAR(45) NULL,
  ua VARCHAR(300) NULL,
  signed_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_consent_client (center_id, client_id, signed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS registrations (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  client_id BIGINT NULL,
  phone_hash CHAR(64) NULL,
  national_hash CHAR(64) NULL,
  name VARCHAR(160) NULL,
  password_hash VARCHAR(255) NULL,
  verify_fail_count INT NOT NULL DEFAULT 0,
  last_ip VARCHAR(45) NULL,
  device_fp CHAR(32) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reg_phone (center_id, phone_hash),
  KEY ix_reg_client (center_id, client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------- assignments -------------------------------

CREATE TABLE IF NOT EXISTS assignments (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  code VARCHAR(24) NOT NULL,
  client_id BIGINT NOT NULL,
  test_id INT NOT NULL,
  test_code VARCHAR(40) NOT NULL,
  assigned_by INT NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'adaptive',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  token_hash CHAR(64) NOT NULL,
  token_prefix CHAR(6) NOT NULL,
  token_clear VARCHAR(30) NULL,
  otp_hash CHAR(64) NULL,
  otp_reveal VARCHAR(120) NULL,
  otp_plain VARCHAR(10) NULL,
  otp_attempts INT NOT NULL DEFAULT 0,
  verify_last4 TINYINT NOT NULL DEFAULT 1,
  due_at DATETIME NULL,
  expires_at DATETIME NULL,
  note VARCHAR(400) NULL,
  instructions_extra MEDIUMTEXT NULL,
  scans INT NOT NULL DEFAULT 0,
  used_at DATETIME NULL,
  meta MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  cancelled_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assign_token (token_hash),
  UNIQUE KEY uq_assign_code (center_id, code),
  KEY ix_assign_client (center_id, client_id, created_at),
  KEY ix_assign_status (center_id, status, created_at),
  KEY ix_assign_test (center_id, test_code),
  KEY ix_assign_prefix (token_prefix)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS qr_codes (
  id BIGINT NOT NULL AUTO_INCREMENT,
  assignment_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'screen',
  target_url VARCHAR(300) NOT NULL,
  svg MEDIUMTEXT NULL,
  expires_at DATETIME NULL,
  scans INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_qr_assign (assignment_id, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------ live sessions ------------------------------

CREATE TABLE IF NOT EXISTS assessment_sessions (
  id BIGINT NOT NULL AUTO_INCREMENT,
  code VARCHAR(24) NOT NULL,
  center_id INT NOT NULL,
  client_id BIGINT NOT NULL,
  assignment_id BIGINT NULL,
  test_id INT NOT NULL,
  test_code VARCHAR(40) NOT NULL,
  mode VARCHAR(20) NOT NULL DEFAULT 'adaptive',
  status VARCHAR(20) NOT NULL DEFAULT 'started',
  items_asked INT NOT NULL DEFAULT 0,
  trait_items INT NOT NULL DEFAULT 0,
  validity_items INT NOT NULL DEFAULT 0,
  current_seq INT NOT NULL DEFAULT 0,
  pending_item VARCHAR(24) NULL,
  pending_hash CHAR(64) NULL,
  chain_hash CHAR(64) NULL,
  session_key_hash CHAR(64) NULL,
  engine_state MEDIUMTEXT NULL,
  started_at DATETIME NOT NULL,
  last_activity_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  ip VARCHAR(45) NULL,
  ua VARCHAR(300) NULL,
  device_fp CHAR(32) NULL,
  screen MEDIUMTEXT NULL,
  locale VARCHAR(20) NULL,
  tz_offset SMALLINT NULL,
  events_count INT NOT NULL DEFAULT 0,
  integrity_score INT NOT NULL DEFAULT 100,
  integrity_verdict VARCHAR(30) NULL,
  validity_score INT NOT NULL DEFAULT 100,
  flags MEDIUMTEXT NULL,
  termination_reason VARCHAR(60) NULL,
  terminate_note VARCHAR(300) NULL,
  resumed_count INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sess_code (center_id, code),
  KEY ix_sess_center (center_id, status, last_activity_at),
  KEY ix_sess_client (center_id, client_id),
  KEY ix_sess_assign (assignment_id),
  KEY ix_sess_started (started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS session_items (
  id BIGINT NOT NULL AUTO_INCREMENT,
  session_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  seq INT NOT NULL,
  item_id BIGINT NULL,
  item_code VARCHAR(24) NOT NULL,
  domain VARCHAR(10) NULL,
  facet VARCHAR(10) NULL,
  kind VARCHAR(16) NOT NULL DEFAULT 'trait',
  scale VARCHAR(10) NULL,
  value TINYINT NULL,
  scored TINYINT NULL,
  rt_ms INT NULL,
  shown_at DATETIME NULL,
  answered_at DATETIME NULL,
  client_ts BIGINT NULL,
  hmac CHAR(64) NULL,
  flagged VARCHAR(40) NULL,
  source VARCHAR(16) NOT NULL DEFAULT 'online',
  PRIMARY KEY (id),
  UNIQUE KEY uq_seq (session_id, seq),
  KEY ix_si_center (center_id, session_id),
  KEY ix_si_item (item_code),
  KEY ix_si_domain (session_id, domain, kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS session_events (
  id BIGINT NOT NULL AUTO_INCREMENT,
  session_id BIGINT NULL,
  center_id INT NOT NULL,
  seq INT NOT NULL DEFAULT 0,
  type VARCHAR(30) NOT NULL,
  severity TINYINT NOT NULL DEFAULT 1,
  meta MEDIUMTEXT NULL,
  client_ts BIGINT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_ev_session (session_id, created_at),
  KEY ix_ev_type (center_id, type, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS monitor_snapshots (
  id BIGINT NOT NULL AUTO_INCREMENT,
  session_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  progress DECIMAL(5,2) NOT NULL DEFAULT 0,
  items INT NOT NULL DEFAULT 0,
  risk INT NOT NULL DEFAULT 0,
  events MEDIUMTEXT NULL,
  latency_ms INT NULL,
  ts DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_mon_sess (session_id, ts)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

</details>

<details><summary><code>app/database/migrations/003_results.sql</code> — 179 خط</summary>

```sql
-- ===========================================================================
-- XSES 1.0 · migration 003 · results, validity, reports, distribution
-- ===========================================================================

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS scores (
  id BIGINT NOT NULL AUTO_INCREMENT,
  session_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  client_id BIGINT NULL,
  test_id INT NULL,
  param VARCHAR(10) NOT NULL,
  level VARCHAR(12) NOT NULL DEFAULT 'facet',
  raw INT NULL,
  raw_projected DECIMAL(8,2) NULL,
  raw_max INT NULL,
  n_items INT NOT NULL DEFAULT 0,
  theta DECIMAL(7,4) NULL,
  se DECIMAL(6,4) NULL,
  T DECIMAL(6,2) NULL,
  T_classical DECIMAL(6,2) NULL,
  percentile DECIMAL(6,2) NULL,
  band VARCHAR(6) NULL,
  confidence VARCHAR(12) NULL,
  stop_reason VARCHAR(40) NULL,
  boundary TINYINT NOT NULL DEFAULT 0,
  usable TINYINT NOT NULL DEFAULT 1,
  divergence DECIMAL(6,2) NULL,
  reliability DECIMAL(5,3) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_score (session_id, param),
  KEY ix_score_center (center_id, param, T),
  KEY ix_score_client (client_id, param)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS validity_indices (
  id BIGINT NOT NULL AUTO_INCREMENT,
  session_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  scale VARCHAR(10) NOT NULL,
  label VARCHAR(160) NULL,
  value DECIMAL(10,2) NULL,
  unit VARCHAR(60) NULL,
  t DECIMAL(6,2) NULL,
  verdict VARCHAR(10) NOT NULL DEFAULT 'na',
  weight DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  detail MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_vi (session_id, scale),
  KEY ix_vi_center (center_id, scale, verdict)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS session_summary (
  session_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  client_id BIGINT NOT NULL,
  test_code VARCHAR(40) NOT NULL,
  mode VARCHAR(20) NULL,
  items_total INT NOT NULL DEFAULT 0,
  items_trait INT NOT NULL DEFAULT 0,
  items_validity INT NOT NULL DEFAULT 0,
  mean_T DECIMAL(6,2) NULL,
  max_domain VARCHAR(10) NULL,
  min_domain VARCHAR(10) NULL,
  integrity_score INT NOT NULL DEFAULT 100,
  integrity_verdict VARCHAR(30) NULL,
  validity_score INT NOT NULL DEFAULT 100,
  duration_ms BIGINT NOT NULL DEFAULT 0,
  events_count INT NOT NULL DEFAULT 0,
  completed_at DATETIME NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (session_id),
  KEY ix_ss_center (center_id, completed_at),
  KEY ix_ss_client (client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reports (
  id BIGINT NOT NULL AUTO_INCREMENT,
  code VARCHAR(24) NOT NULL,
  center_id INT NOT NULL,
  client_id BIGINT NOT NULL,
  session_id BIGINT NOT NULL,
  test_id INT NULL,
  test_code VARCHAR(40) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'needs_review',
  version INT NOT NULL DEFAULT 1,
  prev_report_id BIGINT NULL,
  data LONGTEXT NULL,
  digest CHAR(16) NULL,
  headline VARCHAR(400) NULL,
  one_line VARCHAR(300) NULL,
  mean_T DECIMAL(6,2) NULL,
  integrity_verdict VARCHAR(30) NULL,
  validity_score INT NOT NULL DEFAULT 100,
  created_by INT NULL,
  reviewed_by INT NULL,
  reviewed_at DATETIME NULL,
  reviewer_note MEDIUMTEXT NULL,
  published_by INT NULL,
  published_at DATETIME NULL,
  void_reason VARCHAR(300) NULL,
  share_token CHAR(24) NULL,
  share_expires_at DATETIME NULL,
  views INT NOT NULL DEFAULT 0,
  downloads INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_report_code (code),
  UNIQUE KEY uq_report_session (session_id, version),
  KEY ix_rep_center (center_id, status, created_at),
  KEY ix_rep_client (client_id, created_at),
  KEY ix_rep_share (share_token),
  KEY ix_rep_queue (center_id, integrity_verdict, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_reviews (
  id BIGINT NOT NULL AUTO_INCREMENT,
  report_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  reviewer_id INT NOT NULL,
  action VARCHAR(20) NOT NULL,
  note MEDIUMTEXT NULL,
  edits MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_rr_report (report_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_shares (
  id BIGINT NOT NULL AUTO_INCREMENT,
  report_id BIGINT NOT NULL,
  center_id INT NOT NULL,
  token CHAR(24) NOT NULL,
  label VARCHAR(120) NULL,
  pin VARCHAR(8) NULL,
  expires_at DATETIME NULL,
  allow_download TINYINT NOT NULL DEFAULT 1,
  watermark TINYINT NOT NULL DEFAULT 1,
  views INT NOT NULL DEFAULT 0,
  last_ip VARCHAR(45) NULL,
  revoked_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_share_token (token),
  KEY ix_share_rep (report_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS report_verifications (
  id BIGINT NOT NULL AUTO_INCREMENT,
  report_code VARCHAR(24) NOT NULL,
  center_code VARCHAR(20) NULL,
  digest CHAR(16) NULL,
  result VARCHAR(20) NOT NULL DEFAULT 'unknown',
  ip VARCHAR(45) NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_verify_code (report_code, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- baseline "longitudinal" index so a returning client can be compared over time
CREATE TABLE IF NOT EXISTS client_param_history (
  id BIGINT NOT NULL AUTO_INCREMENT,
  center_id INT NOT NULL,
  client_id BIGINT NOT NULL,
  param VARCHAR(10) NOT NULL,
  T DECIMAL(6,2) NOT NULL,
  se DECIMAL(6,4) NULL,
  band VARCHAR(6) NULL,
  session_id BIGINT NOT NULL,
  measured_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cph (client_id, param, session_id),
  KEY ix_cph_client (center_id, client_id, param, measured_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

</details>

---

*تولیدشده در 2026-12-13 توسط `tools/gen-schema-doc.js` — 47 جدول، 3 فایل مهاجرت.*
