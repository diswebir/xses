-- =============================================================================
-- XSES - Professional Psychological Testing Platform
-- Database schema for MySQL / MariaDB (cPanel compatible)
-- Run via the /install wizard or: mysql -u user -p database < seeds/schema.sql
-- =============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- -----------------------------------------------------
-- 1. Global settings (installation flag, site config)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `settings`;
CREATE TABLE `settings` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `key` varchar(100) NOT NULL,
  `value` text,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_settings_key` (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 2. Packages (test bundles sold to centers)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `packages`;
CREATE TABLE `packages` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  `description` text,
  `price` decimal(12, 2) NOT NULL DEFAULT 0.00,
  `referral_quota` int NOT NULL DEFAULT 0 COMMENT 'maximum number of referrals (patients) for this center',
  `test_access` json NOT NULL COMMENT 'list of test codes the center can use, e.g. ["neo"]',
  `duration_months` int NOT NULL DEFAULT 12,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 3. Centers (tenants - fully isolated)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `centers`;
CREATE TABLE `centers` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(200) NOT NULL,
  `code` varchar(100) NOT NULL COMMENT 'unique slug for center (used in QR/URLs)',
  `contact_name` varchar(150),
  `email` varchar(150),
  `phone` varchar(50),
  `address` text,
  `package_id` int unsigned,
  `subscription_start` date,
  `subscription_end` date,
  `status` enum('active','suspended','expired') NOT NULL DEFAULT 'active',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_centers_code` (`code`),
  KEY `fk_centers_package` (`package_id`),
  CONSTRAINT `fk_centers_package` FOREIGN KEY (`package_id`) REFERENCES `packages` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 4. Users (super_admin | center_admin | receptionist)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `users`;
CREATE TABLE `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `center_id` int unsigned DEFAULT NULL COMMENT 'NULL for super_admin',
  `username` varchar(100) NOT NULL,
  `email` varchar(150),
  `password_hash` varchar(255) NOT NULL,
  `role` enum('super_admin','center_admin','receptionist') NOT NULL DEFAULT 'receptionist',
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `last_login` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_users_username` (`username`),
  KEY `fk_users_center` (`center_id`),
  KEY `idx_users_center_role` (`center_id`, `role`),
  CONSTRAINT `fk_users_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 5. Referrals (patients / examinees) - belong to a center
-- -----------------------------------------------------
DROP TABLE IF EXISTS `referrals`;
CREATE TABLE `referrals` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `center_id` int unsigned NOT NULL,
  `national_id` varchar(50),
  `full_name` varchar(200) NOT NULL,
  `phone` varchar(50),
  `birth_date` date,
  `gender` enum('male','female','other'),
  `qr_token` varchar(255) NOT NULL COMMENT 'signed token embedded in QR code',
  `status` enum('active','completed','suspended') NOT NULL DEFAULT 'active',
  `created_by` int unsigned,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_referrals_qr_token` (`qr_token`),
  KEY `fk_referrals_center` (`center_id`),
  KEY `fk_referrals_creator` (`created_by`),
  KEY `idx_referrals_center_status` (`center_id`, `status`),
  CONSTRAINT `fk_referrals_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_referrals_creator` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 6. Test definitions (catalog of available tests)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `tests`;
CREATE TABLE `tests` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `code` varchar(50) NOT NULL COMMENT 'e.g. neo',
  `name` varchar(200) NOT NULL COMMENT 'e.g. NEO PI-R',
  `description` text,
  `domains` json NOT NULL COMMENT 'list of domain keys, e.g. ["N","E","O","A","C"]',
  `default_min_items_per_facet` int NOT NULL DEFAULT 8,
  `default_max_items_per_facet` int NOT NULL DEFAULT 20,
  `confidence_threshold` decimal(5, 3) NOT NULL DEFAULT 0.500,
  `time_limit_minutes` int NOT NULL DEFAULT 45,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tests_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 7. Items (item bank) - one row per question
-- -----------------------------------------------------
DROP TABLE IF EXISTS `items`;
CREATE TABLE `items` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `test_id` int unsigned NOT NULL,
  `domain` char(1) NOT NULL COMMENT 'N,E,O,A,C',
  `facet` varchar(20) NOT NULL COMMENT 'facet key, e.g. N1_anxiety',
  `facet_title` varchar(150) NOT NULL,
  `item_code` varchar(50) NOT NULL COMMENT 'e.g. N1_01',
  `content` text NOT NULL COMMENT 'question text (simple language)',
  `direction` enum('normal','reverse') NOT NULL DEFAULT 'normal',
  `validity_scale` enum('none','lie','infrequency','consistency') NOT NULL DEFAULT 'none',
  `consistency_pair` varchar(50) DEFAULT NULL COMMENT 'paired item code for consistency check',
  `sort_order` int NOT NULL DEFAULT 0,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_items_test` (`test_id`),
  KEY `idx_items_domain_facet` (`domain`, `facet`),
  KEY `idx_items_item_code` (`item_code`),
  CONSTRAINT `fk_items_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 8. Test sessions (one session = one examinee taking one test)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `test_sessions`;
CREATE TABLE `test_sessions` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `center_id` int unsigned NOT NULL,
  `referral_id` int unsigned NOT NULL,
  `test_id` int unsigned NOT NULL,
  `session_token` varchar(255) NOT NULL COMMENT 'un-guessable token for the candidate to resume',
  `status` enum('started','in_progress','completed','abandoned','expired') NOT NULL DEFAULT 'started',
  `current_facet` varchar(50) DEFAULT NULL,
  `items_asked` int NOT NULL DEFAULT 0,
  `items_correct_confidence` tinyint(1) NOT NULL DEFAULT 0,
  `started_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `expires_at` datetime NOT NULL,
  `ip_address` varchar(45),
  `user_agent` text,
    `violation_count` int NOT NULL DEFAULT 0,
  `violation_limit` int NOT NULL DEFAULT 5,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_sessions_token` (`session_token`),
  KEY `fk_sessions_center` (`center_id`),
  KEY `fk_sessions_referral` (`referral_id`),
  KEY `fk_sessions_test` (`test_id`),
  KEY `idx_sessions_center_status` (`center_id`, `status`),
  CONSTRAINT `fk_sessions_center` FOREIGN KEY (`center_id`) REFERENCES `centers` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sessions_referral` FOREIGN KEY (`referral_id`) REFERENCES `referrals` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_sessions_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 9. Responses (candidate answers) - the core measurement data
-- -----------------------------------------------------
DROP TABLE IF EXISTS `responses`;
CREATE TABLE `responses` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `session_id` int unsigned NOT NULL,
  `item_id` int unsigned NOT NULL,
  `answer` tinyint unsigned NOT NULL COMMENT '1..5 Likert',
  `response_time_ms` int unsigned DEFAULT NULL,
  `asked_order` int NOT NULL DEFAULT 0,
  `violation_flag` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_responses_session` (`session_id`),
  KEY `fk_responses_item` (`item_id`),
  UNIQUE KEY `uk_responses_session_item` (`session_id`, `item_id`),
  CONSTRAINT `fk_responses_session` FOREIGN KEY (`session_id`) REFERENCES `test_sessions` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_responses_item` FOREIGN KEY (`item_id`) REFERENCES `items` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 10. Anti-cheat violation log
-- -----------------------------------------------------
DROP TABLE IF EXISTS `test_violations`;
CREATE TABLE `test_violations` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `session_id` int unsigned NOT NULL,
  `type` enum('tab_switch','visibility_hidden','copy_paste','right_click','fullscreen_exit','devtools_suspected','manual') NOT NULL,
  `detail` varchar(255),
  `occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_violations_session` (`session_id`),
  KEY `idx_violations_session_time` (`session_id`, `occurred_at`),
  CONSTRAINT `fk_violations_session` FOREIGN KEY (`session_id`) REFERENCES `test_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 11. Test results (final scoring + professional analysis)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `test_results`;
CREATE TABLE `test_results` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `session_id` int unsigned NOT NULL,
  `raw_facet_scores` json NOT NULL COMMENT 'facet_key -> {mean, raw_sum, n_items}',
  `raw_domain_scores` json NOT NULL COMMENT 'domain_key -> mean',
  `t_scores` json NOT NULL COMMENT 'domain/facet -> T-score',
  `percentiles` json NOT NULL,
  `bands` json NOT NULL COMMENT 'low/average/high per facet',
  `validity_flags` json NOT NULL COMMENT 'lie, infrequency, consistency, tab_violations',
  `analysis_summary` text COMMENT 'professional narrative summary in Persian',
  `facet_analysis` json COMMENT 'per-facet professional interpretation',
  `recommendations` text,
  `completed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_results_session` (`session_id`),
  CONSTRAINT `fk_results_session` FOREIGN KEY (`session_id`) REFERENCES `test_sessions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 12. Normative data placeholder (replace with local norms)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `norms`;
CREATE TABLE `norms` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `test_id` int unsigned NOT NULL,
  `domain` char(1) NOT NULL,
  `facet` varchar(20) DEFAULT NULL,
  `age_min` int DEFAULT NULL,
  `age_max` int DEFAULT NULL,
  `gender` enum('male','female','other') DEFAULT NULL,
  `mean_score` decimal(6, 3) NOT NULL DEFAULT 3.000,
  `std_score` decimal(6, 3) NOT NULL DEFAULT 0.800,
  `source` varchar(200),
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_norms_test` (`test_id`),
  CONSTRAINT `fk_norms_test` FOREIGN KEY (`test_id`) REFERENCES `tests` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- -----------------------------------------------------
-- 13. Audit log (who did what, when)
-- -----------------------------------------------------
DROP TABLE IF EXISTS `audit_logs`;
CREATE TABLE `audit_logs` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `user_id` int unsigned DEFAULT NULL,
  `center_id` int unsigned DEFAULT NULL,
  `action` varchar(100) NOT NULL,
  `target_type` varchar(50),
  `target_id` int unsigned,
  `detail` text,
  `ip_address` varchar(45),
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_user_time` (`user_id`, `created_at`),
  KEY `idx_audit_center_time` (`center_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;

-- -----------------------------------------------------
-- Seed data: NEO PI-R test definition + default package
-- -----------------------------------------------------
INSERT IGNORE INTO `settings` (`key`, `value`) VALUES ('installed', '0'), ('site_name', 'XSES پلتفرم آزمون روانشناسی');

INSERT IGNORE INTO `tests` (`code`, `name`, `description`, `domains`, `default_min_items_per_facet`, `default_max_items_per_facet`, `confidence_threshold`, `time_limit_minutes`, `is_active`)
VALUES ('neo', 'NEO PI-R (آزمون شخصیت نیو)', 'سنجش پنج شاخه شخصیت و ۳۰ زیرشاخه با روش تکی مرحلاتی هوشمند (CAT)', '["N","E","O","A","C"]', 8, 20, 0.500, 45, 1);

INSERT IGNORE INTO `packages` (`name`, `description`, `price`, `referral_quota`, `test_access`, `duration_months`, `is_active`, `created_at`)
VALUES ('پسته پایه مرکز', 'دسترسی به آزمون NEO و ۱۰۰ مراجعین', 0, 100, '["neo"]', 12, 1, NOW());

-- Audit trigger helper is application-side; no DB triggers needed for cPanel compatibility.
