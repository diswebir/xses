-- =============================================================
--  رازی | schema.mysql.sql
--  MySQL 5.7+ / MariaDB 10.2+  —  InnoDB  —  utf8mb4_unicode_ci
--  نام جداول با پیشوند (پیش‌فرض: razi_) در زمان نصب تزریق می‌شود.
--  JSON‌ها در ستون‌های LONGTEXT ذخیره و در لایه اپ سریالایز می‌شوند
--  (سازگاری با MySQL 5.7 و هاست‌های اشتراکی).
-- =============================================================

CREATE TABLE IF NOT EXISTS `{{p}}settings` (
  `key`   VARCHAR(100) NOT NULL PRIMARY KEY,
  `value` LONGTEXT NULL,
  `updated_at` DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NULL,
  `role` VARCHAR(20) NOT NULL DEFAULT 'staff', -- super_admin | center_admin | staff
  `username` VARCHAR(60) NOT NULL,
  `pass_hash` VARCHAR(120) NOT NULL,
  `display_name` VARCHAR(120) NULL,
  `phone` VARCHAR(30) NULL,
  `email` VARCHAR(120) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active', -- active | disabled
  `must_change` TINYINT NOT NULL DEFAULT 0,
  `last_login` DATETIME NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`),
  KEY `ix_users_center` (`center_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}packages` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(40) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `price` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `duration_days` INT NOT NULL DEFAULT 365,
  `max_clients` INT NOT NULL DEFAULT 100,
  `max_assessments` INT NOT NULL DEFAULT 200,
  `max_staff` INT NOT NULL DEFAULT 3,
  `features` LONGTEXT NULL,
  `active` TINYINT NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_pkg_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}centers` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(40) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `city` VARCHAR(80) NULL,
  `address` VARCHAR(255) NULL,
  `phone` VARCHAR(30) NULL,
  `email` VARCHAR(120) NULL,
  `contact_name` VARCHAR(120) NULL,
  `package_id` INT UNSIGNED NULL,
  `expires_at` DATE NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active', -- active | suspended | expired
  `credits_used` INT NOT NULL DEFAULT 0,
  `settings` LONGTEXT NULL,
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_center_code` (`code`), KEY `ix_center_pkg` (`package_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}tests` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(40) NOT NULL,
  `title` VARCHAR(160) NOT NULL,
  `subtitle` VARCHAR(255) NULL,
  `kind` VARCHAR(40) NULL,            -- personality | clinical | cognitive
  `lang` VARCHAR(10) NOT NULL DEFAULT 'fa',
  `scale_model` VARCHAR(40) NULL,     -- five_factor
  `item_count` INT NOT NULL DEFAULT 0,
  `config` LONGTEXT NULL,
  `license_note` TEXT NULL,
  `active` TINYINT NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_test_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}package_tests` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `package_id` INT UNSIGNED NOT NULL,
  `test_id` INT UNSIGNED NOT NULL,
  `form_code` VARCHAR(40) NULL,
  `params` LONGTEXT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_pt` (`package_id`,`test_id`,`form_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}forms` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` INT UNSIGNED NOT NULL,
  `code` VARCHAR(40) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `mode` VARCHAR(20) NOT NULL DEFAULT 'adaptive', -- adaptive | fixed
  `params` LONGTEXT NULL,
  `pool` LONGTEXT NULL,
  `active` TINYINT NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_form` (`test_id`,`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}items` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `test_id` INT UNSIGNED NOT NULL,
  `code` VARCHAR(20) NOT NULL,
  `domain` VARCHAR(5) NULL,           -- N E O A C
  `facet` VARCHAR(8) NULL,            -- N1 .. C6
  `facet_name` VARCHAR(80) NULL,
  `text` TEXT NOT NULL,
  `hint` VARCHAR(200) NULL,
  `keyed` VARCHAR(4) NULL,            -- rf
  `reverse` TINYINT NOT NULL DEFAULT 0,
  `a` DECIMAL(5,2) NOT NULL DEFAULT 1.00,
  `b` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `source` VARCHAR(30) NOT NULL DEFAULT 'supplemental', -- ipip_marker | supplemental | licensed
  `kind` VARCHAR(20) NOT NULL DEFAULT 'normal',         -- normal | attention | validity_sd | pair_probe
  `pair_id` VARCHAR(20) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active',
  PRIMARY KEY (`id`), UNIQUE KEY `uq_item` (`test_id`,`code`),
  KEY `ix_item_domain` (`test_id`,`domain`,`status`), KEY `ix_item_facet` (`test_id`,`facet`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}clients` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `code` VARCHAR(30) NOT NULL,
  `first_name` VARCHAR(80) NULL,
  `last_name` VARCHAR(80) NULL,
  `national_id_hash` VARCHAR(80) NULL,
  `national_id_last4` VARCHAR(4) NULL,
  `dob` DATE NULL,
  `gender` VARCHAR(10) NULL,
  `phone` VARCHAR(30) NULL,
  `email` VARCHAR(120) NULL,
  `referrer` VARCHAR(120) NULL,
  `note` TEXT NULL,
  `tags` LONGTEXT NULL,
  `archived` TINYINT NOT NULL DEFAULT 0,
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_client_code` (`center_id`,`code`),
  KEY `ix_client_center` (`center_id`,`archived`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}sessions` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token` VARCHAR(40) NOT NULL,
  `center_id` INT UNSIGNED NOT NULL,
  `client_id` INT UNSIGNED NULL,
  `test_id` INT UNSIGNED NOT NULL,
  `form_id` INT UNSIGNED NULL,
  `form_code` VARCHAR(40) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'queued', -- queued|awaiting_enroll|in_progress|submitted|expired|voided
  `pin_hash` VARCHAR(120) NULL,
  `strict_identity` TINYINT NOT NULL DEFAULT 1,
  `enroll` LONGTEXT NULL,
  `answers` LONGTEXT NULL,
  `asked` LONGTEXT NULL,
  `state` LONGTEXT NULL,
  `scores` LONGTEXT NULL,
  `validity` LONGTEXT NULL,
  `proctor` LONGTEXT NULL,
  `engine_trace` LONGTEXT NULL,
  `attempts` INT NOT NULL DEFAULT 0,
  `started_at` DATETIME NULL,
  `submitted_at` DATETIME NULL,
  `expires_at` DATETIME NULL,
  `deadline_at` DATETIME NULL,
  `device_hash` VARCHAR(80) NULL,
  `ip_hash` VARCHAR(80) NULL,
  `user_agent` VARCHAR(255) NULL,
  `credits_charged` TINYINT NOT NULL DEFAULT 0,
  `created_by` INT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL,
  `void_reason` VARCHAR(160) NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_sess_token` (`token`),
  KEY `ix_sess_center` (`center_id`,`status`), KEY `ix_sess_client` (`client_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}proctor_events` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `session_id` INT UNSIGNED NOT NULL,
  `type` VARCHAR(40) NOT NULL,
  `level` VARCHAR(10) NOT NULL DEFAULT 'info', -- info | warn | critical
  `item_code` VARCHAR(20) NULL,
  `detail` LONGTEXT NULL,
  `at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), KEY `ix_pe_sess` (`session_id`,`at`), KEY `ix_pe_center` (`center_id`,`type`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}reports` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `session_id` INT UNSIGNED NOT NULL,
  `code` VARCHAR(30) NOT NULL,
  `payload` LONGTEXT NULL,
  `sig` VARCHAR(80) NOT NULL,
  `created_at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_rep_code` (`code`), KEY `ix_rep_sess` (`session_id`), KEY `ix_rep_center` (`center_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}audit_log` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NULL,
  `actor_id` INT UNSIGNED NULL,
  `actor_role` VARCHAR(20) NULL,
  `actor_name` VARCHAR(120) NULL,
  `action` VARCHAR(60) NOT NULL,
  `entity` VARCHAR(40) NULL,
  `entity_id` VARCHAR(40) NULL,
  `meta` LONGTEXT NULL,
  `ip_hash` VARCHAR(80) NULL,
  `at` DATETIME NOT NULL,
  PRIMARY KEY (`id`), KEY `ix_al_center` (`center_id`,`at`), KEY `ix_al_action` (`action`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}item_usage` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `center_id` INT UNSIGNED NOT NULL,
  `item_id` INT UNSIGNED NOT NULL,
  `uses` INT NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_iu` (`center_id`,`item_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `{{p}}login_attempts` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `key` VARCHAR(120) NOT NULL,
  `count` INT NOT NULL DEFAULT 0,
  `until` DATETIME NULL,
  `updated_at` DATETIME NULL,
  PRIMARY KEY (`id`), UNIQUE KEY `uq_la` (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
