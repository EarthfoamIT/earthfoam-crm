-- Migration: 2027-01-02 Retail Person Accounts, Sri Lanka Geo, Email Privacy, and Extra Profile Fields
-- Idempotent for MySQL 8.0+

ALTER TABLE `crm_emails`
  ADD COLUMN IF NOT EXISTS `is_private` TINYINT(1) NOT NULL DEFAULT 0 AFTER `is_pinned`;

ALTER TABLE `crm_companies`
  ADD COLUMN IF NOT EXISTS `account_kind` ENUM('BUSINESS', 'INDIVIDUAL') NOT NULL DEFAULT 'BUSINESS' AFTER `customer_type`,
  ADD COLUMN IF NOT EXISTS `customer_category` VARCHAR(150) NULL AFTER `account_kind`,
  ADD COLUMN IF NOT EXISTS `brand_name` VARCHAR(150) NULL AFTER `customer_category`,
  ADD COLUMN IF NOT EXISTS `district` VARCHAR(120) NULL AFTER `city`,
  ADD COLUMN IF NOT EXISTS `province` VARCHAR(120) NULL AFTER `district`,
  ADD COLUMN IF NOT EXISTS `linkedin` VARCHAR(500) NULL AFTER `website`;

ALTER TABLE `crm_contacts`
  ADD COLUMN IF NOT EXISTS `whatsapp_number` VARCHAR(64) NULL AFTER `phone`,
  ADD COLUMN IF NOT EXISTS `linkedin` VARCHAR(500) NULL AFTER `whatsapp_number`;
