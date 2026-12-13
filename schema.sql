-- شِمای دیتابیس MySQL (utf8mb4). هر جدول مرکز‌دار دارای center_id برای ایزولاسیون است.
CREATE TABLE IF NOT EXISTS packages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  max_assessments INT NOT NULL,
  duration_days INT NOT NULL DEFAULT 365,
  price BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS centers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  phone VARCHAR(40) NULL,
  address VARCHAR(255) NULL,
  package_id INT NULL,
  package_expires_at DATETIME NULL,
  used_assessments INT NOT NULL DEFAULT 0,
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_center_package FOREIGN KEY (package_id) REFERENCES packages(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  center_id INT NULL,
  role ENUM('superadmin','owner','secretary') NOT NULL,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  status ENUM('active','disabled') NOT NULL DEFAULT 'active',
  last_login_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_users_center (center_id),
  CONSTRAINT fk_user_center FOREIGN KEY (center_id) REFERENCES centers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS patients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  center_id INT NOT NULL,
  full_name VARCHAR(160) NOT NULL,
  phone VARCHAR(40) NULL,
  birth_year SMALLINT NULL,
  gender ENUM('female','male','other') NULL,
  consent_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_patients_center (center_id),
  CONSTRAINT fk_patient_center FOREIGN KEY (center_id) REFERENCES centers(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  center_id INT NOT NULL,
  patient_id INT NOT NULL,
  created_by INT NULL,
  test_code VARCHAR(40) NOT NULL DEFAULT 'BIG5-LONG',
  token CHAR(48) NOT NULL UNIQUE,
  seed VARCHAR(64) NOT NULL,
  status ENUM('pending','in_progress','completed','expired') NOT NULL DEFAULT 'pending',
  expires_at DATETIME NOT NULL,
  started_at DATETIME NULL,
  completed_at DATETIME NULL,
  current_code VARCHAR(20) NULL,
  current_shown_at DATETIME(3) NULL,
  tab_switches INT NOT NULL DEFAULT 0,
  result_json LONGTEXT NULL,
  validity VARCHAR(20) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_assess_center (center_id),
  INDEX idx_assess_patient (patient_id),
  CONSTRAINT fk_assess_center FOREIGN KEY (center_id) REFERENCES centers(id) ON DELETE CASCADE,
  CONSTRAINT fk_assess_patient FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS responses (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  assessment_id INT NOT NULL,
  seq INT NOT NULL,
  item_code VARCHAR(20) NOT NULL,
  value TINYINT NOT NULL,
  shown_at DATETIME(3) NULL,
  answered_at DATETIME(3) NULL,
  rt_ms INT NULL,
  UNIQUE KEY uq_resp_seq (assessment_id, seq),
  UNIQUE KEY uq_resp_item (assessment_id, item_code),
  CONSTRAINT fk_resp_assess FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) PRIMARY KEY,
  data MEDIUMTEXT NOT NULL,
  expires BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
