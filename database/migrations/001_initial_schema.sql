-- Guess RA2 Unit - MySQL 8.0 initial schema
-- Target: MySQL Community Server 8.0.46+

CREATE DATABASE IF NOT EXISTS `guess_ra2_unit`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE `guess_ra2_unit`;

CREATE TABLE IF NOT EXISTS `schema_migrations` (
  `version` VARCHAR(32) NOT NULL,
  `description` VARCHAR(255) NOT NULL,
  `applied_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`version`)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `content_versions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `version_key` VARCHAR(64) NOT NULL,
  `ruleset_version` INT UNSIGNED NOT NULL,
  `status` ENUM('draft', 'published', 'retired') NOT NULL DEFAULT 'draft',
  `source_hash` CHAR(64) NULL,
  `published_at` TIMESTAMP(6) NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_content_versions_version_key` (`version_key`),
  CONSTRAINT `chk_content_versions_ruleset_version`
    CHECK (`ruleset_version` > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `source_files` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `edition` ENUM('ra2', 'yuris-revenge', 'shared', 'manual') NOT NULL,
  `source_type` ENUM('rules', 'art', 'localization', 'inventory-ocr', 'curation') NOT NULL,
  `file_name` VARCHAR(255) NOT NULL,
  `relative_path` VARCHAR(1024) NULL,
  `sha256` CHAR(64) NOT NULL,
  `byte_size` BIGINT UNSIGNED NOT NULL,
  `text_encoding` VARCHAR(64) NULL,
  `import_status` ENUM('discovered', 'parsed', 'curated', 'rejected') NOT NULL DEFAULT 'discovered',
  `imported_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_source_files_version_hash` (`content_version_id`, `sha256`),
  KEY `ix_source_files_kind` (`edition`, `source_type`),
  CONSTRAINT `fk_source_files_content_version`
    FOREIGN KEY (`content_version_id`) REFERENCES `content_versions` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `raw_ini_sections` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `section_name` VARCHAR(255) NOT NULL,
  `section_order` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_raw_ini_section_order` (`source_file_id`, `section_order`),
  KEY `ix_raw_ini_section_name` (`source_file_id`, `section_name`),
  CONSTRAINT `fk_raw_ini_sections_source_file`
    FOREIGN KEY (`source_file_id`) REFERENCES `source_files` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `raw_ini_properties` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `section_id` BIGINT UNSIGNED NOT NULL,
  `property_name` VARCHAR(255) NOT NULL,
  `property_value` TEXT NOT NULL,
  `property_order` INT UNSIGNED NOT NULL,
  `source_line` INT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_raw_ini_property_order` (`section_id`, `property_order`),
  KEY `ix_raw_ini_property_name` (`property_name`),
  CONSTRAINT `fk_raw_ini_properties_section`
    FOREIGN KEY (`section_id`) REFERENCES `raw_ini_sections` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `units` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `unit_key` VARCHAR(128) NOT NULL,
  `internal_id` VARCHAR(64) NOT NULL,
  `name_zh_hans` VARCHAR(255) NOT NULL,
  `name_en` VARCHAR(255) NULL,
  `unit_type` ENUM(
    'infantry',
    'naval',
    'aircraft-only',
    'vehicle',
    'defense-building',
    'production-building',
    'neutral-building'
  ) NOT NULL,
  `transport_capacity` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `turret_type` ENUM('none', 'free', 'stationary-only') NOT NULL,
  `range_value` DECIMAL(10, 4) NULL,
  `dps_value` DECIMAL(12, 4) NULL,
  `tech_tier` ENUM('t1', 't2-radar', 't3-lab', 't4-spy', 'none-capture') NOT NULL,
  `footprint` VARCHAR(32) NOT NULL,
  `control_type` ENUM('immune', 'yuri', 'yuri-prime', 'instant-ground') NOT NULL,
  `cost` INT UNSIGNED NULL,
  `guessable` BOOLEAN NOT NULL DEFAULT TRUE,
  `answer_eligible` BOOLEAN NOT NULL DEFAULT FALSE,
  `curation_status` ENUM('draft', 'reviewed', 'approved', 'rejected') NOT NULL DEFAULT 'draft',
  `notes` TEXT NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_units_version_key` (`content_version_id`, `unit_key`),
  UNIQUE KEY `uq_units_version_internal_id` (`content_version_id`, `internal_id`),
  KEY `ix_units_answer_pool` (`content_version_id`, `answer_eligible`, `curation_status`),
  KEY `ix_units_name_zh_hans` (`name_zh_hans`),
  CONSTRAINT `fk_units_content_version`
    FOREIGN KEY (`content_version_id`) REFERENCES `content_versions` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_units_transport_capacity`
    CHECK (`transport_capacity` IN (0, 1, 5, 10)),
  CONSTRAINT `chk_units_range_value`
    CHECK (`range_value` IS NULL OR `range_value` >= 0),
  CONSTRAINT `chk_units_dps_value`
    CHECK (`dps_value` IS NULL OR `dps_value` >= 0),
  CONSTRAINT `chk_units_footprint`
    CHECK (`footprint` = '<1' OR `footprint` REGEXP '^[1-9][0-9]*x[1-9][0-9]*$'),
  CONSTRAINT `chk_units_answer_eligible`
    CHECK (`answer_eligible` = FALSE OR (`guessable` = TRUE AND `curation_status` = 'approved'))
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `factions` (
  `code` ENUM('allies', 'soviets', 'yuri', 'neutral') NOT NULL,
  `name_zh_hans` VARCHAR(32) NOT NULL,
  `name_en` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `uq_factions_name_zh_hans` (`name_zh_hans`)
) ENGINE=InnoDB;

INSERT INTO `factions` (`code`, `name_zh_hans`, `name_en`) VALUES
  ('allies', CONVERT(0xE79B9FE5869B USING utf8mb4), 'Allies'),
  ('soviets', CONVERT(0xE88B8FE5869B USING utf8mb4), 'Soviets'),
  ('yuri', CONVERT(0xE5B0A4E9878C USING utf8mb4), 'Yuri'),
  ('neutral', CONVERT(0xE4B8ADE7AB8B USING utf8mb4), 'Neutral')
ON DUPLICATE KEY UPDATE
  `name_zh_hans` = VALUES(`name_zh_hans`),
  `name_en` = VALUES(`name_en`);

CREATE TABLE IF NOT EXISTS `unit_factions` (
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `faction_code` ENUM('allies', 'soviets', 'yuri', 'neutral') NOT NULL,
  PRIMARY KEY (`unit_id`, `faction_code`),
  KEY `ix_unit_factions_faction` (`faction_code`, `unit_id`),
  CONSTRAINT `fk_unit_factions_unit`
    FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `fk_unit_factions_faction`
    FOREIGN KEY (`faction_code`) REFERENCES `factions` (`code`)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `unit_aliases` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `locale` VARCHAR(16) NOT NULL DEFAULT 'zh-Hans',
  `alias` VARCHAR(255) NOT NULL,
  `normalized_alias` VARCHAR(255) NOT NULL,
  `alias_type` ENUM('translation', 'abbreviation', 'pinyin', 'internal', 'community') NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_unit_aliases_unit_alias` (`unit_id`, `locale`, `normalized_alias`),
  KEY `ix_unit_aliases_search` (`locale`, `normalized_alias`),
  CONSTRAINT `fk_unit_aliases_unit`
    FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `unit_weapons` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `weapon_slot` ENUM('primary', 'deployed') NOT NULL,
  `internal_id` VARCHAR(128) NULL,
  `name_zh_hans` VARCHAR(255) NOT NULL,
  `name_en` VARCHAR(255) NULL,
  `range_value` DECIMAL(10, 4) NULL,
  `dps_value` DECIMAL(12, 4) NULL,
  `calculation_notes` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_unit_weapons_slot` (`unit_id`, `weapon_slot`),
  CONSTRAINT `fk_unit_weapons_unit`
    FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `chk_unit_weapons_range`
    CHECK (`range_value` IS NULL OR `range_value` >= 0),
  CONSTRAINT `chk_unit_weapons_dps`
    CHECK (`dps_value` IS NULL OR `dps_value` >= 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `unit_source_refs` (
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `section_name` VARCHAR(255) NULL,
  `locator` VARCHAR(1024) NULL,
  `checked_at` DATE NOT NULL,
  `notes` TEXT NULL,
  PRIMARY KEY (`unit_id`, `source_file_id`),
  CONSTRAINT `fk_unit_source_refs_unit`
    FOREIGN KEY (`unit_id`) REFERENCES `units` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `fk_unit_source_refs_source_file`
    FOREIGN KEY (`source_file_id`) REFERENCES `source_files` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `daily_puzzles` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `puzzle_key` VARCHAR(255) NOT NULL,
  `mode` VARCHAR(32) NOT NULL DEFAULT 'classic',
  `puzzle_date` DATE NOT NULL,
  `timezone` VARCHAR(64) NOT NULL DEFAULT 'Asia/Shanghai',
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `ruleset_version` INT UNSIGNED NOT NULL,
  `answer_unit_id` BIGINT UNSIGNED NOT NULL,
  `selection_type` ENUM('hmac', 'override') NOT NULL DEFAULT 'hmac',
  `override_reason` VARCHAR(1024) NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_daily_puzzles_key` (`puzzle_key`),
  UNIQUE KEY `uq_daily_puzzles_day` (`mode`, `puzzle_date`, `timezone`),
  CONSTRAINT `fk_daily_puzzles_content_version`
    FOREIGN KEY (`content_version_id`) REFERENCES `content_versions` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_daily_puzzles_answer_unit`
    FOREIGN KEY (`answer_unit_id`) REFERENCES `units` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_daily_puzzles_override_reason`
    CHECK (`selection_type` = 'hmac' OR `override_reason` IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `daily_aggregates` (
  `puzzle_id` BIGINT UNSIGNED NOT NULL,
  `started_count` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `completed_count` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `solved_count` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `total_guess_count` BIGINT UNSIGNED NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`puzzle_id`),
  CONSTRAINT `fk_daily_aggregates_puzzle`
    FOREIGN KEY (`puzzle_id`) REFERENCES `daily_puzzles` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `chk_daily_aggregates_counts`
    CHECK (`solved_count` <= `completed_count` AND `completed_count` <= `started_count`)
) ENGINE=InnoDB;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('001', 'Initial content, raw source, puzzle, and aggregate schema')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
