-- =====================================================================
-- RavanSanj — اسکیمای پایگاه‌داده (MySQL 5.7+ / MariaDB 10.3+)
-- کدگذاری: utf8mb4 / utf8mb4_unicode_ci
-- همه زمان‌ها UTC ذخیره می‌شوند.
-- =====================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ---------------------------------------------------------------------
-- حساب‌های پلتفرم
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS accounts (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role              VARCHAR(20)  NOT NULL DEFAULT 'center',
  status            VARCHAR(20)  NOT NULL DEFAULT 'active',
  name              VARCHAR(120) NOT NULL,
  username          VARCHAR(80)  NOT NULL,
  password_hash     VARCHAR(255) NOT NULL,
  email             VARCHAR(190) NULL,
  mobile            VARCHAR(20)  NULL,
  center_id         BIGINT UNSIGNED NULL,
  license_code      VARCHAR(40)  NULL,
  license_status    VARCHAR(20)  NULL,
  license_expires_at DATETIME    NULL,
  invoice_limit     INT UNSIGNED NULL,
  invoice_used      INT UNSIGNED NOT NULL DEFAULT 0,
  force_password_change TINYINT(1) NOT NULL DEFAULT 0,
  last_login_at     DATETIME NULL,
  last_login_ip     VARCHAR(64) NULL,
  created_by        BIGINT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_accounts_username (username),
  UNIQUE KEY uq_accounts_license (license_code),
  KEY idx_accounts_center (center_id),
  KEY idx_accounts_role (role, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- مراکز
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS centers (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(150) NOT NULL,
  slug           VARCHAR(80)  NOT NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active',
  owner_name     VARCHAR(120) NULL,
  mobile         VARCHAR(20)  NULL,
  phone          VARCHAR(30)  NULL,
  email          VARCHAR(190) NULL,
  address        VARCHAR(500) NULL,
  city           VARCHAR(80)  NULL,
  province       VARCHAR(80)  NULL,
  description    TEXT NULL,
  settings       JSON NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_centers_slug (slug),
  KEY idx_centers_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- لایسنس‌ها و بسته‌ها
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS packages (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code           VARCHAR(40)  NOT NULL,
  name           VARCHAR(120) NOT NULL,
  description    TEXT NULL,
  client_limit   INT UNSIGNED NOT NULL DEFAULT 50,
  exam_codes     TEXT NULL,            -- JSON آرایه کدهای آزمون
  price          INT UNSIGNED NOT NULL DEFAULT 0,   -- تومان
  status         VARCHAR(20)  NOT NULL DEFAULT 'active',
  sort_order     INT NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_packages_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS licenses (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  center_id      BIGINT UNSIGNED NULL,
  code           VARCHAR(40)  NOT NULL,
  package_code   VARCHAR(40)  NOT NULL,
  package_name   VARCHAR(120) NOT NULL,
  exam_codes     TEXT NULL,
  client_limit   INT UNSIGNED NOT NULL DEFAULT 0,
  clients_used   INT UNSIGNED NOT NULL DEFAULT 0,
  status         VARCHAR(20)  NOT NULL DEFAULT 'unused',  -- unused | active | expired | revoked
  issued_by      BIGINT UNSIGNED NULL,
  notes          VARCHAR(500) NULL,
  issued_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  activated_at   DATETIME NULL,
  expires_at     DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_licenses_code (code),
  KEY idx_licenses_center (center_id),
  KEY idx_licenses_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- آزمون‌ها و بانک سوال
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code           VARCHAR(40)  NOT NULL,
  name           VARCHAR(190) NOT NULL,
  short_name     VARCHAR(80)  NULL,
  description    TEXT NULL,
  version        VARCHAR(20)  NOT NULL DEFAULT '1.0',
  author         VARCHAR(190) NULL,
  question_count INT UNSIGNED NOT NULL DEFAULT 0,
  duration_min    INT UNSIGNED NOT NULL DEFAULT 45,
  min_minutes     INT UNSIGNED NOT NULL DEFAULT 8,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active',
  settings       JSON NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_exams_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS questions (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id        BIGINT UNSIGNED NOT NULL,
  external_id    VARCHAR(20)  NOT NULL,       -- مثلا NEO-001
  facet_code     VARCHAR(10)  NULL,           -- N1..N6,E1..E6,O1..O6,A1..A6,C1..C6 (سوالات اعتبارسنجی null)
  domain_code    CHAR(1)      NULL,           -- N,E,O,A,C (سوالات اعتبارسنجی null)
  text_fa        TEXT NOT NULL,
  reverse        TINYINT(1)   NOT NULL DEFAULT 0,
  weight         DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  bank_origin    VARCHAR(30)  NOT NULL DEFAULT 'standard',  -- standard | extended | validity
  role           VARCHAR(30)  NOT NULL DEFAULT 'trait',     -- trait | validity
  validity_type  VARCHAR(30)  NULL,           -- attention | infrequency | inconsistency | social_desirability
  expected_value DECIMAL(5,2) NULL,           -- پاسخ مورد انتظار برای سوالات توجه
  tolerance      DECIMAL(5,2) NULL,
  difficulty     DECIMAL(4,2) NULL,
  discrimination DECIMAL(4,2) NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active',
  sort_order     INT NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_questions_external (exam_id, external_id),
  KEY idx_questions_facet (exam_id, facet_code, role, status),
  KEY idx_questions_role (exam_id, role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS facets (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id        BIGINT UNSIGNED NOT NULL,
  code           VARCHAR(10)  NOT NULL,       -- N1
  domain_code    CHAR(1)      NOT NULL,       -- N
  name_fa        VARCHAR(120) NOT NULL,
  short_fa       VARCHAR(60)  NULL,
  definition_fa  TEXT NULL,
  high_fa        TEXT NULL,                   -- توصیف نمره بالا
  low_fa         TEXT NULL,                   -- توصیف نمره پایین
  sort_order     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_facets_code (exam_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS domains (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id        BIGINT UNSIGNED NOT NULL,
  code           CHAR(1)      NOT NULL,
  name_fa        VARCHAR(120) NOT NULL,
  short_fa       VARCHAR(60)  NULL,
  definition_fa  TEXT NULL,
  high_fa        TEXT NULL,
  low_fa         TEXT NULL,
  color          VARCHAR(20)  NULL,
  sort_order     INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_domains_code (exam_id, code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS norms (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  exam_id        BIGINT UNSIGNED NOT NULL,
  scale_type     VARCHAR(20)  NOT NULL,   -- domain | facet | validity
  scale_code     VARCHAR(10)  NOT NULL,
  gender         VARCHAR(10)  NOT NULL DEFAULT 'all',
  mean           DECIMAL(8,3) NOT NULL,
  sd             DECIMAL(8,3) NOT NULL,
  n              INT UNSIGNED NULL,
  source         VARCHAR(190) NULL,
  notes          VARCHAR(500) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_norms_scale (exam_id, scale_type, scale_code, gender)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- مراجعین و پرونده‌ها
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clients (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  center_id      BIGINT UNSIGNED NOT NULL,
  full_name      VARCHAR(150) NOT NULL,
  mobile         VARCHAR(20)  NOT NULL,
  national_id    VARCHAR(10)  NULL,
  birth_date     DATETIME NULL,
  gender         VARCHAR(16)  NOT NULL DEFAULT 'unspecified',
  email          VARCHAR(190) NULL,
  notes          TEXT NULL,
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_clients_center_mobile (center_id, mobile),
  KEY idx_clients_center (center_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- نشانه‌های آزمون (QR)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tokens (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  center_id      BIGINT UNSIGNED NOT NULL,
  exam_id        BIGINT UNSIGNED NOT NULL,
  public_code    VARCHAR(16)  NOT NULL,
  secret_hash    CHAR(64)     NOT NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'open',  -- open | claimed | consumed | expired | revoked
  client_name    VARCHAR(150) NULL,                    -- پیش‌ثبت نام اختیاری
  client_mobile  VARCHAR(20)  NULL,
  note           VARCHAR(300) NULL,
  created_by     BIGINT UNSIGNED NULL,
  session_id     BIGINT UNSIGNED NULL,
  expires_at     DATETIME NOT NULL,
  claimed_at     DATETIME NULL,
  consumed_at    DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tokens_code (public_code),
  KEY idx_tokens_center (center_id, status, created_at),
  KEY idx_tokens_exam (exam_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- آزمون‌ها و پاسخ‌ها
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessions (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid           CHAR(36)     NOT NULL,
  center_id      BIGINT UNSIGNED NOT NULL,
  exam_id        BIGINT UNSIGNED NOT NULL,
  token_id       BIGINT UNSIGNED NULL,
  client_id      BIGINT UNSIGNED NULL,
  guest_token    CHAR(64)     NOT NULL,       -- هش توکن دسترسی مهمان (بدون لاگین)
  status         VARCHAR(20)  NOT NULL DEFAULT 'created', -- created|inprogress|completed|abandoned|invalidated
  mode           VARCHAR(20)  NOT NULL DEFAULT 'adaptive', -- adaptive|full240
  plan_json      LONGTEXT NULL,               -- طرح پرسش (پارامترها و شناسه سوالات)
  consent_at     DATETIME NULL,
  started_at     DATETIME NULL,
  last_seen_at   DATETIME NULL,
  deadline_at    DATETIME NULL,
  completed_at   DATETIME NULL,
  time_total_sec INT UNSIGNED NULL,
  device_info    VARCHAR(300) NULL,
  ip_hash        CHAR(64) NULL,
  flags_json     TEXT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_uuid (uuid),
  UNIQUE KEY uq_sessions_guest (guest_token),
  UNIQUE KEY uq_sessions_token (token_id),
  KEY idx_sessions_center (center_id, status),
  KEY idx_sessions_client (client_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS responses (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id     BIGINT UNSIGNED NOT NULL,
  question_id    BIGINT UNSIGNED NOT NULL,
  position       INT UNSIGNED NOT NULL,
  value          TINYINT NOT NULL,
  reaction_ms    INT UNSIGNED NULL,
  presented_at   DATETIME NULL,
  answered_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_responses_session_question (session_id, question_id),
  KEY idx_responses_session (session_id, position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS integrity_events (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id     BIGINT UNSIGNED NOT NULL,
  center_id      BIGINT UNSIGNED NOT NULL,
  event_type     VARCHAR(40)  NOT NULL,   -- focus_lost|focus_gain|visibility_hidden|paste|copy|contextmenu|devtools|multi_tab|rapid|timeout|system
  severity       VARCHAR(20)  NOT NULL DEFAULT 'info',
  details        VARCHAR(500) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_integrity_session (session_id, created_at),
  KEY idx_integrity_center (center_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS result_reports (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id        BIGINT UNSIGNED NOT NULL,
  center_id         BIGINT UNSIGNED NOT NULL,
  exam_id           BIGINT UNSIGNED NOT NULL,
  report_version    VARCHAR(20) NOT NULL DEFAULT '1.0',
  status            VARCHAR(20) NOT NULL DEFAULT 'ready',
  validity_json     LONGTEXT NULL,
  scores_json       LONGTEXT NULL,
  narrative_json    LONGTEXT NULL,
  summary_json      LONGTEXT NULL,
  flags_json        TEXT NULL,
  generated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_reports_session (session_id),
  KEY idx_reports_center (center_id, generated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- گزارش فعالیت مرکز (Audit log)
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_type     VARCHAR(20)  NOT NULL,   -- superadmin|center|client|system
  actor_id       BIGINT UNSIGNED NULL,
  center_id      BIGINT UNSIGNED NULL,
  action         VARCHAR(60)  NOT NULL,
  entity_type    VARCHAR(40)  NULL,
  entity_id      BIGINT UNSIGNED NULL,
  details        VARCHAR(500) NULL,
  ip_hash        CHAR(64)     NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_center (center_id, created_at),
  KEY idx_audit_actor (actor_type, actor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS settings (
  skey           VARCHAR(80)  NOT NULL,
  svalue         LONGTEXT NULL,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (skey)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version        VARCHAR(40) NOT NULL,
  applied_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
