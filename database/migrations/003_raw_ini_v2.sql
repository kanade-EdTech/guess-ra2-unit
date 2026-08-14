-- Guess RA2 Unit - lossless Westwood INI raw layer v2
-- Preserves decoded source lines and structured parser diagnostics.

USE `guess_ra2_unit`;

ALTER TABLE `source_files`
  ADD COLUMN `parser_version` VARCHAR(64) NULL AFTER `text_encoding`,
  ADD COLUMN `source_line_count` INT UNSIGNED NULL AFTER `parser_version`,
  ADD COLUMN `diagnostic_count` INT UNSIGNED NOT NULL DEFAULT 0 AFTER `source_line_count`;

ALTER TABLE `raw_ini_sections`
  ADD COLUMN `source_line` INT UNSIGNED NULL AFTER `section_order`,
  ADD COLUMN `raw_header` TEXT NULL AFTER `source_line`,
  ADD COLUMN `comment_text` TEXT NULL AFTER `raw_header`;

ALTER TABLE `raw_ini_properties`
  CHANGE COLUMN `property_value` `normalized_value` TEXT NOT NULL,
  ADD COLUMN `raw_value` TEXT NULL AFTER `normalized_value`,
  ADD COLUMN `comment_text` TEXT NULL AFTER `raw_value`,
  ADD COLUMN `normalization_rule` VARCHAR(64) NULL AFTER `comment_text`;

CREATE TABLE IF NOT EXISTS `raw_ini_lines` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `source_line` INT UNSIGNED NOT NULL,
  `line_kind` ENUM('blank', 'comment', 'section', 'property', 'unparsed') NOT NULL,
  `raw_text` MEDIUMTEXT NOT NULL,
  `line_ending` ENUM('crlf', 'lf', 'cr', 'eof') NOT NULL,
  `section_order` INT UNSIGNED NULL,
  `property_order` INT UNSIGNED NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_raw_ini_line_number` (`source_file_id`, `source_line`),
  KEY `ix_raw_ini_line_kind` (`source_file_id`, `line_kind`),
  CONSTRAINT `fk_raw_ini_lines_source_file`
    FOREIGN KEY (`source_file_id`) REFERENCES `source_files` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `raw_ini_diagnostics` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `diagnostic_order` INT UNSIGNED NOT NULL,
  `severity` ENUM('info', 'warning', 'error') NOT NULL,
  `diagnostic_code` VARCHAR(64) NOT NULL,
  `message` VARCHAR(1024) NOT NULL,
  `source_line` INT UNSIGNED NULL,
  `section_name` VARCHAR(255) NULL,
  `property_name` VARCHAR(255) NULL,
  `details_json` JSON NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_raw_ini_diagnostic_order` (`source_file_id`, `diagnostic_order`),
  KEY `ix_raw_ini_diagnostic_code` (`source_file_id`, `severity`, `diagnostic_code`),
  CONSTRAINT `fk_raw_ini_diagnostics_source_file`
    FOREIGN KEY (`source_file_id`) REFERENCES `source_files` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('003', 'Lossless INI lines, raw values, and structured parser diagnostics')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
