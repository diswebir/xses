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
