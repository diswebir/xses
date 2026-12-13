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
