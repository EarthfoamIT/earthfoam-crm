-- Earthfoam CRM — MySQL 8 Schema (`earthfoam_crm`)
-- Completely isolated from the ERP (`hexsys`) database.
-- Design Rules:
--   1. 1 table = 1 clear business concept (no polymorphic entity_type/entity_id tables).
--   2. Plain, SQL-editable columns (no JSON blobs for core business data).
--   3. Clean foreign keys and indexes for fast CRM queries and easy manual admin maintenance.

CREATE DATABASE IF NOT EXISTS `earthfoam_crm`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `earthfoam_crm`;

-- ---------------------------------------------------------------------------
-- 1. Users, Teams, Countries & UI Preferences
-- ---------------------------------------------------------------------------

CREATE TABLE `crm_users` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(150) NOT NULL,
  `role` ENUM('SUPER_ADMIN', 'DIVISION_ADMIN', 'MANAGER', 'REP') NOT NULL DEFAULT 'REP',
  `erp_company_id` INT NULL DEFAULT 3 COMMENT 'NULL = Both (Super Admin), 3 = Export, 7 = Local',
  `erp_user_id` BIGINT NULL COMMENT 'Optional link to hexsys.user.id',
  `erp_sales_code` VARCHAR(30) NULL,
  `auth_provider` ENUM('GOOGLE', 'PASSWORD', 'BOTH') NOT NULL DEFAULT 'GOOGLE',
  `password_hash` VARCHAR(255) NULL,
  `password_changed_at` DATETIME NULL,
  `managed_regions` VARCHAR(500) NULL COMMENT 'Comma-separated regions for MANAGER role',
  `managed_countries` VARCHAR(500) NULL COMMENT 'Comma-separated countries for MANAGER role',
  `permissions_json` TEXT NULL COMMENT 'Per-module access levels (companies, people, opportunities, campaigns)',
  `avatar_url` VARCHAR(500) NULL,
  `signature_html` MEDIUMTEXT NULL COMMENT 'Per-user HTML email signature',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `failed_login_attempts` INT NOT NULL DEFAULT 0,
  `locked_until` DATETIME NULL,
  `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
  `invite_token_hash` VARCHAR(255) NULL,
  `invite_expires_at` DATETIME NULL,
  `last_login_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_users_email` (`email`),
  KEY `idx_crm_users_erp_user` (`erp_user_id`),
  KEY `idx_crm_users_division` (`erp_company_id`)
) ENGINE=InnoDB;

CREATE TABLE `crm_security_policy` (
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
) ENGINE=InnoDB;

CREATE TABLE `crm_password_history` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pw_hist_user` (`user_id`, `id`),
  CONSTRAINT `fk_pw_hist_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_user_devices` (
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
) ENGINE=InnoDB;

CREATE TABLE `crm_security_audit_logs` (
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
) ENGINE=InnoDB;

CREATE TABLE `crm_teams` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(120) NOT NULL,
  `erp_company_id` INT NOT NULL DEFAULT 3 COMMENT '3 = Export, 7 = Local',
  `region` VARCHAR(80) NULL COMMENT 'e.g. Northern America, Asia, Oceania, Local',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_teams_name` (`name`)
) ENGINE=InnoDB;

CREATE TABLE `crm_team_members` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `team_id` BIGINT UNSIGNED NOT NULL,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `team_role` ENUM('LEAD', 'MEMBER') NOT NULL DEFAULT 'MEMBER',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_team_member` (`team_id`, `user_id`),
  CONSTRAINT `fk_tm_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_tm_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_countries` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `country` VARCHAR(80) NOT NULL,
  `region` VARCHAR(80) NOT NULL,
  `subregion` VARCHAR(80) NULL,
  `alpha3` VARCHAR(5) NULL COMMENT 'ISO-3166 alpha-3 code for Global Map Dashboard',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_country_name` (`country`),
  KEY `idx_crm_countries_region` (`region`, `subregion`),
  KEY `idx_crm_countries_alpha3` (`alpha3`)
) ENGINE=InnoDB;

CREATE TABLE `crm_user_view_prefs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `screen_key` VARCHAR(80) NOT NULL COMMENT 'companies, people, opportunities',
  `view_name` VARCHAR(100) NOT NULL DEFAULT 'default',
  `is_default` TINYINT(1) NOT NULL DEFAULT 1,
  `column_order` TEXT NULL COMMENT 'Comma-separated ordered column IDs',
  `hidden_columns` TEXT NULL COMMENT 'Comma-separated hidden column IDs',
  `density` ENUM('compact', 'comfortable', 'spacious') NOT NULL DEFAULT 'comfortable',
  `saved_filters` TEXT NULL,
  `view_mode` ENUM('table', 'kanban') NOT NULL DEFAULT 'table',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_user_screen_view` (`user_id`, `screen_key`, `view_name`),
  CONSTRAINT `fk_uvp_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 2. Unified Companies & Contacts (Prospect -> Sample -> Current)
-- ---------------------------------------------------------------------------

CREATE TABLE `crm_companies` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `erp_company_id` INT NOT NULL DEFAULT 3 COMMENT '3 = Export, 7 = Local',
  `erp_customer_id` BIGINT NULL COMMENT 'hexsys.custsup.id once promoted or imported',
  `erp_customer_code` VARCHAR(20) NULL COMMENT 'hexsys.custsup.cscode',
  `name` VARCHAR(255) NOT NULL,
  `normalized_name` VARCHAR(255) NOT NULL,
  `customer_type` ENUM('POTENTIAL', 'SAMPLE', 'CURRENT', 'INACTIVE', 'CLOSED') NOT NULL DEFAULT 'POTENTIAL',
  `account_kind` ENUM('BUSINESS', 'INDIVIDUAL') NOT NULL DEFAULT 'BUSINESS',
  `customer_category` VARCHAR(150) NULL,
  `brand_name` VARCHAR(150) NULL,
  `address` TEXT NULL,
  `city` VARCHAR(100) NULL,
  `district` VARCHAR(120) NULL,
  `province` VARCHAR(120) NULL,
  `country` VARCHAR(80) NULL,
  `region` VARCHAR(80) NULL,
  `subregion` VARCHAR(80) NULL,
  `website` VARCHAR(255) NULL,
  `linkedin` VARCHAR(500) NULL,
  `email_domains` VARCHAR(500) NULL COMMENT 'Comma-separated corporate domains (no gmail/yahoo/internal)',
  `sales_person_id` BIGINT UNSIGNED NULL,
  `account_holder_id` BIGINT UNSIGNED NULL,
  `team_id` BIGINT UNSIGNED NULL,
  `visibility` ENUM('ALL', 'TEAM', 'INDIVIDUALS', 'PRIVATE') NOT NULL DEFAULT 'TEAM',
  `lead_source` VARCHAR(120) NULL,
  `notes` TEXT NULL,
  `promoted_sample_at` DATETIME NULL,
  `promoted_customer_at` DATETIME NULL,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_erp_company_customer` (`erp_company_id`, `erp_customer_id`),
  KEY `idx_companies_division_type` (`erp_company_id`, `customer_type`),
  KEY `idx_companies_geo` (`country`, `region`, `subregion`),
  KEY `idx_companies_normalized_name` (`normalized_name`),
  KEY `idx_companies_sales_person` (`sales_person_id`),
  KEY `idx_companies_team` (`team_id`),
  CONSTRAINT `fk_comp_sales` FOREIGN KEY (`sales_person_id`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_comp_holder` FOREIGN KEY (`account_holder_id`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_comp_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_comp_creator` FOREIGN KEY (`created_by`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_company_access` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `company_id` BIGINT UNSIGNED NOT NULL,
  `team_id` BIGINT UNSIGNED NULL,
  `user_id` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_comp_team_access` (`company_id`, `team_id`),
  UNIQUE KEY `uq_comp_user_access` (`company_id`, `user_id`),
  CONSTRAINT `fk_ca_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ca_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ca_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_contacts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `company_id` BIGINT UNSIGNED NULL COMMENT 'Nullable for exhibition/individual leads without a company yet',
  `erp_company_id` INT NOT NULL DEFAULT 3,
  `full_name` VARCHAR(180) NOT NULL,
  `title` VARCHAR(150) NULL,
  `role_tag` ENUM('PRIMARY', 'FINANCE', 'MARKETING', 'LOGISTICS', 'PURCHASING', 'OTHER') NOT NULL DEFAULT 'OTHER',
  `email` VARCHAR(255) NULL,
  `phone` VARCHAR(60) NULL,
  `whatsapp_number` VARCHAR(64) NULL,
  `linkedin` VARCHAR(500) NULL,
  `country` VARCHAR(80) NULL COMMENT 'Fallback when company_id is NULL',
  `region` VARCHAR(80) NULL COMMENT 'Fallback when company_id is NULL',
  `lead_source` VARCHAR(120) NULL COMMENT 'e.g. Exhibition - Interzum 2026',
  `owner_id` BIGINT UNSIGNED NULL,
  `team_id` BIGINT UNSIGNED NULL,
  `visibility` ENUM('ALL', 'TEAM', 'INDIVIDUALS', 'PRIVATE') NOT NULL DEFAULT 'TEAM',
  `status` ENUM('ACTIVE', 'LEFT_COMPANY', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
  `do_not_email` TINYINT(1) NOT NULL DEFAULT 0,
  `bounced` TINYINT(1) NOT NULL DEFAULT 0,
  `notes` TEXT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_contacts_company` (`company_id`),
  KEY `idx_contacts_email` (`email`),
  KEY `idx_contacts_geo` (`country`, `region`),
  KEY `idx_contacts_owner` (`owner_id`),
  CONSTRAINT `fk_contact_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_contact_owner` FOREIGN KEY (`owner_id`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_contact_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 3. Pipeline Stages, Opportunities & Activities
-- ---------------------------------------------------------------------------

CREATE TABLE `crm_pipeline_stages` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `erp_company_id` INT NOT NULL DEFAULT 3 COMMENT '3 = Export stages, 7 = Local stages',
  `stage_name` VARCHAR(100) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `default_win_pct` TINYINT UNSIGNED NOT NULL DEFAULT 10,
  `is_won` TINYINT(1) NOT NULL DEFAULT 0,
  `is_lost` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_stages_div_order` (`erp_company_id`, `sort_order`)
) ENGINE=InnoDB;

CREATE TABLE `crm_opportunities` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `erp_company_id` INT NOT NULL DEFAULT 3,
  `company_id` BIGINT UNSIGNED NULL COMMENT 'Nullable if opened for a standalone exhibition contact',
  `contact_id` BIGINT UNSIGNED NULL,
  `stage_id` BIGINT UNSIGNED NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `amount` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD' COMMENT 'Default USD (Export) or LKR (Local)',
  `amount_usd` DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  `win_probability` TINYINT UNSIGNED NOT NULL DEFAULT 10 COMMENT '0 to 100',
  `expected_close_date` DATE NULL,
  `actual_close_date` DATE NULL,
  `status` ENUM('OPEN', 'WON', 'LOST') NOT NULL DEFAULT 'OPEN',
  `lost_reason` VARCHAR(255) NULL,
  `owner_id` BIGINT UNSIGNED NULL,
  `team_id` BIGINT UNSIGNED NULL,
  `visibility` ENUM('ALL', 'TEAM', 'INDIVIDUALS', 'PRIVATE') NOT NULL DEFAULT 'TEAM',
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  KEY `idx_opp_company` (`company_id`),
  KEY `idx_opp_stage` (`stage_id`),
  KEY `idx_opp_status_close` (`status`, `expected_close_date`),
  KEY `idx_opp_owner_team` (`owner_id`, `team_id`),
  CONSTRAINT `fk_opp_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_opp_contact` FOREIGN KEY (`contact_id`) REFERENCES `crm_contacts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_opp_stage` FOREIGN KEY (`stage_id`) REFERENCES `crm_pipeline_stages` (`id`),
  CONSTRAINT `fk_opp_owner` FOREIGN KEY (`owner_id`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_opp_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_opp_creator` FOREIGN KEY (`created_by`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_opportunity_access` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `opportunity_id` BIGINT UNSIGNED NOT NULL,
  `team_id` BIGINT UNSIGNED NULL,
  `user_id` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_opp_team_access` (`opportunity_id`, `team_id`),
  UNIQUE KEY `uq_opp_user_access` (`opportunity_id`, `user_id`),
  CONSTRAINT `fk_oa_opp` FOREIGN KEY (`opportunity_id`) REFERENCES `crm_opportunities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_oa_team` FOREIGN KEY (`team_id`) REFERENCES `crm_teams` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_oa_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_activities` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `company_id` BIGINT UNSIGNED NULL,
  `contact_id` BIGINT UNSIGNED NULL,
  `opportunity_id` BIGINT UNSIGNED NULL,
  `activity_type` ENUM('NOTE', 'CALL', 'MEETING', 'TASK', 'STAGE_CHANGE', 'PROMOTION', 'CAMPAIGN') NOT NULL,
  `subject` VARCHAR(255) NULL,
  `body` TEXT NULL,
  `due_at` DATETIME NULL,
  `completed_at` DATETIME NULL,
  `assigned_to` BIGINT UNSIGNED NULL,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_act_company_date` (`company_id`, `created_at`),
  KEY `idx_act_contact_date` (`contact_id`, `created_at`),
  KEY `idx_act_opp_date` (`opportunity_id`, `created_at`),
  KEY `idx_act_tasks_due` (`activity_type`, `assigned_to`, `completed_at`, `due_at`),
  CONSTRAINT `fk_act_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_contact` FOREIGN KEY (`contact_id`) REFERENCES `crm_contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_opp` FOREIGN KEY (`opportunity_id`) REFERENCES `crm_opportunities` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_assigned` FOREIGN KEY (`assigned_to`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 4. Unified Mail Sync (Gmail @earthfoam.com + IceWarp IMAP @earthfoam.lk)
-- ---------------------------------------------------------------------------

CREATE TABLE `crm_mail_accounts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `email` VARCHAR(255) NOT NULL,
  `provider` ENUM('GMAIL', 'IMAP') NOT NULL,
  `encrypted_access_token` TEXT NULL,
  `encrypted_refresh_token` TEXT NULL,
  `token_expiry` DATETIME NULL,
  `imap_host` VARCHAR(255) NULL,
  `imap_port` INT NULL,
  `encrypted_imap_password` TEXT NULL,
  `sync_cursor` VARCHAR(64) NULL COMMENT 'Gmail historyId or IMAP last UID',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `last_synced_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_mail_user_email` (`user_id`, `email`),
  CONSTRAINT `fk_mail_user` FOREIGN KEY (`user_id`) REFERENCES `crm_users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_emails` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `rfc_message_id` VARCHAR(500) NOT NULL,
  `thread_key` VARCHAR(255) NOT NULL COMMENT 'Gmail threadId or normalized subject/RFC root',
  `company_id` BIGINT UNSIGNED NULL,
  `contact_id` BIGINT UNSIGNED NULL,
  `mail_account_id` BIGINT UNSIGNED NULL,
  `direction` ENUM('INBOUND', 'OUTBOUND') NOT NULL,
  `from_email` VARCHAR(255) NOT NULL,
  `to_emails` TEXT NULL,
  `cc_emails` TEXT NULL,
  `subject` VARCHAR(500) NULL,
  `snippet` VARCHAR(500) NULL,
  `body_text` MEDIUMTEXT NULL,
  `body_html_s3_key` VARCHAR(500) NULL COMMENT 'Optional offloaded HTML body in S3',
  `is_pinned` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Pin key pricing/spec emails to top',
  `is_private` TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Admin-hidden private email/thread',
  `has_attachments` TINYINT(1) NOT NULL DEFAULT 0,
  `sent_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_emails_rfc_id` (`rfc_message_id`(255)),
  KEY `idx_emails_company_thread` (`company_id`, `thread_key`, `sent_at`),
  KEY `idx_emails_contact_sent` (`contact_id`, `sent_at`),
  KEY `idx_emails_pinned` (`company_id`, `is_pinned`, `sent_at`),
  CONSTRAINT `fk_email_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_email_contact` FOREIGN KEY (`contact_id`) REFERENCES `crm_contacts` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_email_account` FOREIGN KEY (`mail_account_id`) REFERENCES `crm_mail_accounts` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_email_attachments` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email_id` BIGINT UNSIGNED NOT NULL,
  `filename` VARCHAR(500) NOT NULL,
  `mime_type` VARCHAR(255) NULL,
  `size_bytes` INT UNSIGNED NULL,
  `s3_key` VARCHAR(1000) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_att_email` (`email_id`),
  CONSTRAINT `fk_att_email` FOREIGN KEY (`email_id`) REFERENCES `crm_emails` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 5. Email Templates & Bulk Campaigns (AWS SES)
-- ---------------------------------------------------------------------------

CREATE TABLE `crm_email_templates` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(200) NOT NULL,
  `category` VARCHAR(80) NULL COMMENT 'Holiday Greeting, Product Launch, Follow-up',
  `erp_company_id` INT NULL COMMENT 'NULL = shared, 3 = Export, 7 = Local',
  `subject` VARCHAR(500) NOT NULL,
  `body_html` MEDIUMTEXT NOT NULL,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_tpl_creator` FOREIGN KEY (`created_by`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_campaigns` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `template_id` BIGINT UNSIGNED NULL,
  `name` VARCHAR(200) NOT NULL,
  `subject` VARCHAR(500) NOT NULL,
  `body_html` MEDIUMTEXT NOT NULL,
  `reply_to_email` VARCHAR(255) NOT NULL,
  `filter_region` VARCHAR(255) NULL,
  `filter_country` VARCHAR(255) NULL,
  `filter_customer_type` VARCHAR(120) NULL,
  `status` ENUM('DRAFT', 'SENDING', 'SENT', 'FAILED') NOT NULL DEFAULT 'DRAFT',
  `total_recipients` INT NOT NULL DEFAULT 0,
  `sent_count` INT NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NULL,
  `sent_at` DATETIME NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_camp_template` FOREIGN KEY (`template_id`) REFERENCES `crm_email_templates` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_camp_creator` FOREIGN KEY (`created_by`) REFERENCES `crm_users` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_campaign_recipients` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `campaign_id` BIGINT UNSIGNED NOT NULL,
  `contact_id` BIGINT UNSIGNED NOT NULL,
  `company_id` BIGINT UNSIGNED NULL,
  `email` VARCHAR(255) NOT NULL,
  `status` ENUM('QUEUED', 'SENT', 'BOUNCED', 'UNSUBSCRIBED', 'FAILED') NOT NULL DEFAULT 'QUEUED',
  `ses_message_id` VARCHAR(255) NULL,
  `sent_at` DATETIME NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_campaign_contact` (`campaign_id`, `contact_id`),
  CONSTRAINT `fk_cr_campaign` FOREIGN KEY (`campaign_id`) REFERENCES `crm_campaigns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cr_contact` FOREIGN KEY (`contact_id`) REFERENCES `crm_contacts` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_cr_company` FOREIGN KEY (`company_id`) REFERENCES `crm_companies` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE `crm_campaign_attachments` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `campaign_id` BIGINT UNSIGNED NOT NULL,
  `filename` VARCHAR(500) NOT NULL,
  `mime_type` VARCHAR(255) NULL,
  `size_bytes` INT UNSIGNED NULL,
  `s3_key` VARCHAR(1000) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_camp_att` (`campaign_id`),
  CONSTRAINT `fk_camp_att_campaign` FOREIGN KEY (`campaign_id`) REFERENCES `crm_campaigns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE `crm_events` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `event_key` VARCHAR(180) NULL,
  `title` VARCHAR(200) NOT NULL,
  `country` VARCHAR(80) NOT NULL DEFAULT 'GLOBAL',
  `event_date` DATE NOT NULL,
  `category` ENUM('GREETING', 'INTERNATIONAL', 'OFFICE_CLOSED', 'TRADE_SHOW', 'HIDDEN') NOT NULL DEFAULT 'GREETING',
  `suggested_subject` VARCHAR(255) NULL,
  `notes` TEXT NULL,
  `is_custom` TINYINT(1) NOT NULL DEFAULT 0,
  `created_by` BIGINT UNSIGNED NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_crm_events_key` (`event_key`),
  KEY `idx_crm_events_date` (`event_date`),
  KEY `idx_crm_events_country` (`country`)
) ENGINE=InnoDB;
