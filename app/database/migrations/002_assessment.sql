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
