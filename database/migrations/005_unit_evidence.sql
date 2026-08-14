-- Guess RA2 Unit - source variants and field-level evidence

USE `guess_ra2_unit`;

CREATE TABLE IF NOT EXISTS `unit_source_variants` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `source_edition` ENUM('ra2', 'yuris-revenge', 'shared', 'manual') NOT NULL,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `internal_id` VARCHAR(128) NOT NULL,
  `source_section_id` BIGINT UNSIGNED NULL,
  `diff_hash` CHAR(64) NULL,
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_unit_source_variant` (`unit_id`, `source_file_id`, `internal_id`, `source_section_id`),
  KEY `ix_unit_source_variant_id` (`source_file_id`, `internal_id`),
  CONSTRAINT `fk_unit_source_variant_unit`
    FOREIGN KEY (`unit_id`, `content_version_id`)
    REFERENCES `units` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `fk_unit_source_variant_file`
    FOREIGN KEY (`source_file_id`, `content_version_id`)
    REFERENCES `source_files` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_unit_source_variant_section`
    FOREIGN KEY (`source_section_id`, `source_file_id`)
    REFERENCES `raw_ini_sections` (`id`, `source_file_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_unit_source_variant_hash`
    CHECK (`diff_hash` IS NULL OR `diff_hash` REGEXP '^[0-9a-f]{64}$')
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `unit_field_evidence` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `unit_id` BIGINT UNSIGNED NOT NULL,
  `field_name` VARCHAR(64) NOT NULL,
  `evidence_order` INT UNSIGNED NOT NULL DEFAULT 0,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `source_section_id` BIGINT UNSIGNED NULL,
  `property_names_json` JSON NULL,
  `raw_value_json` JSON NULL,
  `decided_value_json` JSON NULL,
  `derivation_rule` VARCHAR(128) NOT NULL,
  `formula_version` VARCHAR(64) NULL,
  `confidence` ENUM('exact', 'derived', 'manual') NOT NULL,
  `checked_by` VARCHAR(255) NOT NULL,
  `checked_at` DATE NOT NULL,
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_unit_field_evidence_order` (`unit_id`, `field_name`, `evidence_order`),
  KEY `ix_unit_field_evidence_source` (`source_file_id`, `source_section_id`),
  KEY `ix_unit_field_evidence_review` (`confidence`, `checked_at`),
  CONSTRAINT `fk_unit_field_evidence_unit`
    FOREIGN KEY (`unit_id`, `content_version_id`)
    REFERENCES `units` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `fk_unit_field_evidence_file`
    FOREIGN KEY (`source_file_id`, `content_version_id`)
    REFERENCES `source_files` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_unit_field_evidence_section`
    FOREIGN KEY (`source_section_id`, `source_file_id`)
    REFERENCES `raw_ini_sections` (`id`, `source_file_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_unit_field_evidence_name`
    CHECK (`field_name` REGEXP '^[a-z][A-Za-z0-9]*$'),
  CONSTRAINT `chk_unit_field_evidence_reviewer`
    CHECK (CHAR_LENGTH(TRIM(`checked_by`)) > 0)
) ENGINE=InnoDB;

ALTER TABLE `unit_source_refs`
  ADD COLUMN `content_version_id` BIGINT UNSIGNED NULL AFTER `unit_id`;

UPDATE `unit_source_refs` AS `usr`
JOIN `units` AS `u` ON `u`.`id` = `usr`.`unit_id`
SET `usr`.`content_version_id` = `u`.`content_version_id`;

ALTER TABLE `unit_source_refs`
  MODIFY COLUMN `content_version_id` BIGINT UNSIGNED NOT NULL,
  DROP FOREIGN KEY `fk_unit_source_refs_unit`,
  DROP FOREIGN KEY `fk_unit_source_refs_source_file`,
  ADD CONSTRAINT `fk_unit_source_refs_unit_version`
    FOREIGN KEY (`unit_id`, `content_version_id`)
    REFERENCES `units` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  ADD CONSTRAINT `fk_unit_source_refs_file_version`
    FOREIGN KEY (`source_file_id`, `content_version_id`)
    REFERENCES `source_files` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('005', 'Unit source variants and field-level evidence')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
