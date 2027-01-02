-- Migration: 2027-01-02 ISO 27001 / OWASP ASVS Security Policy, Password History, Device Tracking & Audit Log

ALTER TABLE `crm_users`
  ADD COLUMN `password_changed_at` DATETIME NULL AFTER `password_hash`,
  ADD COLUMN `failed_login_attempts` INT NOT NULL DEFAULT 0 AFTER `is_active`,
  ADD COLUMN `locked_until` DATETIME NULL AFTER `failed_login_attempts`,
  ADD COLUMN `must_change_password` TINYINT(1) NOT NULL DEFAULT 0 AFTER `locked_until`;

CREATE TABLE IF NOT EXISTS `crm_security_policy` (
  `id` TINYINT NOT NULL PRIMARY KEY,
  `min_length` INT NOT NULL DEFAULT 10,
  `require_uppercase` TINYINT(1) NOT NULL DEFAULT 1,
  `require_lowercase` TINYINT(1) NOT NULL DEFAULT 1,
  `require_number` TINYINT(1) NOT NULL DEFAULT 1,
  `require_symbol` TINYINT(1) NOT NULL DEFAULT 1,
  `password_history_count` INT NOT NULL DEFAULT 5,
  `password_rotation_days` INT NOT NULL DEFAULT 90,
  `max_failed_logins` INT NOT NULL DEFAULT 5,
  `lockout_minutes` INT NOT NULL DEFAULT 15,
  `alert_new_device` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_by` BIGINT UNSIGNED NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO `crm_security_policy` (`id`) VALUES (1);

CREATE TABLE IF NOT EXISTS `crm_password_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pw_hist_user` (`user_id`, `id`),
  CONSTRAINT `fk_pw_hist_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_user_devices` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `device_hash` VARCHAR(64) NOT NULL,
  `user_agent` VARCHAR(255) NULL,
  `ip_address` VARCHAR(64) NULL,
  `first_seen_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_seen_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `is_trusted` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_device` (`user_id`, `device_hash`),
  KEY `idx_user_devices_user` (`user_id`),
  CONSTRAINT `fk_user_device_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `crm_security_audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `event_type` VARCHAR(64) NOT NULL,
  `severity` ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'INFO',
  `actor_user_id` BIGINT UNSIGNED NULL,
  `actor_email` VARCHAR(255) NULL,
  `target_type` VARCHAR(64) NULL,
  `target_id` VARCHAR(64) NULL,
  `target_label` VARCHAR(255) NULL,
  `ip_address` VARCHAR(64) NULL,
  `user_agent` VARCHAR(255) NULL,
  `details_json` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_sec_audit_created` (`created_at`),
  KEY `idx_sec_audit_event` (`event_type`, `created_at`),
  KEY `idx_sec_audit_actor` (`actor_user_id`, `created_at`),
  KEY `idx_sec_audit_severity` (`severity`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
