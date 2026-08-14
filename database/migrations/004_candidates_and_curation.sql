-- Guess RA2 Unit - candidate discovery and append-only curation audit

USE `guess_ra2_unit`;

ALTER TABLE `units`
  DROP CHECK `chk_units_transport_capacity`,
  ADD CONSTRAINT `chk_units_transport_capacity`
    CHECK (`transport_capacity` IN (0, 1, 5, 10, 12));

ALTER TABLE `unit_weapons`
  MODIFY COLUMN `weapon_slot` ENUM(
    'primary',
    'secondary',
    'deployed',
    'elite-primary',
    'elite-secondary',
    'special'
  ) NOT NULL,
  ADD COLUMN `source_damage_value` DECIMAL(12, 4) NULL AFTER `name_en`,
  ADD COLUMN `source_rof_value` DECIMAL(12, 4) NULL AFTER `source_damage_value`,
  ADD COLUMN `source_burst_value` DECIMAL(12, 4) NULL AFTER `source_rof_value`,
  ADD COLUMN `source_range_value` DECIMAL(10, 4) NULL AFTER `source_burst_value`,
  ADD COLUMN `dps_formula_version` VARCHAR(64) NULL AFTER `dps_value`,
  ADD CONSTRAINT `chk_unit_weapons_source_values`
    CHECK (
      (`source_damage_value` IS NULL OR `source_damage_value` >= 0)
      AND (`source_rof_value` IS NULL OR `source_rof_value` > 0)
      AND (`source_burst_value` IS NULL OR `source_burst_value` > 0)
    );

ALTER TABLE `raw_ini_sections`
  ADD UNIQUE KEY `uq_raw_ini_section_source` (`id`, `source_file_id`);

ALTER TABLE `source_files`
  ADD UNIQUE KEY `uq_source_files_id_version` (`id`, `content_version_id`);

ALTER TABLE `units`
  ADD UNIQUE KEY `uq_units_id_version` (`id`, `content_version_id`);

CREATE TABLE IF NOT EXISTS `candidate_objects` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `registry_kind` ENUM('infantry', 'vehicle', 'aircraft', 'building') NOT NULL,
  `registry_order` INT UNSIGNED NOT NULL,
  `raw_internal_id` VARCHAR(255) NOT NULL,
  `normalized_internal_id` VARCHAR(128) NOT NULL,
  `resolved_section_id` BIGINT UNSIGNED NULL,
  `status` ENUM(
    'discovered',
    'normalized',
    'review',
    'missing',
    'alias',
    'rejected',
    'promoted'
  ) NOT NULL DEFAULT 'discovered',
  `exclusion_reason` VARCHAR(1024) NULL,
  `alias_of_candidate_id` BIGINT UNSIGNED NULL,
  `promoted_unit_id` BIGINT UNSIGNED NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_candidate_id_version` (`id`, `content_version_id`),
  UNIQUE KEY `uq_candidate_registry_order` (`source_file_id`, `registry_kind`, `registry_order`),
  KEY `ix_candidate_normalized_id` (`normalized_internal_id`),
  KEY `ix_candidate_status` (`source_file_id`, `status`),
  KEY `ix_candidate_resolved_section` (`resolved_section_id`),
  KEY `ix_candidate_alias` (`alias_of_candidate_id`),
  KEY `ix_candidate_promoted_unit` (`promoted_unit_id`),
  CONSTRAINT `fk_candidate_source_file`
    FOREIGN KEY (`source_file_id`, `content_version_id`)
    REFERENCES `source_files` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_candidate_resolved_section`
    FOREIGN KEY (`resolved_section_id`, `source_file_id`)
    REFERENCES `raw_ini_sections` (`id`, `source_file_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_candidate_alias`
    FOREIGN KEY (`alias_of_candidate_id`, `content_version_id`)
    REFERENCES `candidate_objects` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_candidate_promoted_unit`
    FOREIGN KEY (`promoted_unit_id`, `content_version_id`)
    REFERENCES `units` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_candidate_resolution`
    CHECK (
      (`status` = 'promoted' AND `promoted_unit_id` IS NOT NULL)
      OR (`status` <> 'promoted' AND `promoted_unit_id` IS NULL)
    ),
  CONSTRAINT `chk_candidate_exclusion_reason`
    CHECK (`status` NOT IN ('missing', 'rejected', 'alias') OR `exclusion_reason` IS NOT NULL),
  CONSTRAINT `chk_candidate_alias_target`
    CHECK (
      (`status` = 'alias' AND `alias_of_candidate_id` IS NOT NULL)
      OR (`status` <> 'alias' AND `alias_of_candidate_id` IS NULL)
    )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `candidate_field_values` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `candidate_id` BIGINT UNSIGNED NOT NULL,
  `field_name` VARCHAR(64) NOT NULL,
  `raw_value_json` JSON NULL,
  `proposed_value_json` JSON NULL,
  `derivation_rule` VARCHAR(128) NOT NULL,
  `confidence` ENUM('exact', 'derived', 'manual-required') NOT NULL,
  `warning_code` VARCHAR(64) NULL,
  `evidence_json` JSON NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_candidate_field_rule` (`candidate_id`, `field_name`, `derivation_rule`),
  KEY `ix_candidate_field_review` (`confidence`, `warning_code`),
  CONSTRAINT `fk_candidate_field_candidate`
    FOREIGN KEY (`candidate_id`) REFERENCES `candidate_objects` (`id`)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT `chk_candidate_field_name`
    CHECK (`field_name` REGEXP '^[a-z][A-Za-z0-9]*$'),
  CONSTRAINT `chk_candidate_field_warning`
    CHECK (`confidence` <> 'manual-required' OR `warning_code` IS NOT NULL)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `curation_decisions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `candidate_id` BIGINT UNSIGNED NOT NULL,
  `field_name` VARCHAR(64) NULL,
  `previous_value_json` JSON NULL,
  `decided_value_json` JSON NULL,
  `decision` ENUM('approve', 'override', 'exclude', 'needs-review') NOT NULL,
  `rationale` TEXT NOT NULL,
  `evidence_json` JSON NOT NULL,
  `reviewer` VARCHAR(255) NOT NULL,
  `reviewed_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `ix_curation_candidate_time` (`candidate_id`, `reviewed_at`),
  KEY `ix_curation_reviewer_time` (`reviewer`, `reviewed_at`),
  CONSTRAINT `fk_curation_candidate`
    FOREIGN KEY (`candidate_id`) REFERENCES `candidate_objects` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_curation_rationale`
    CHECK (CHAR_LENGTH(TRIM(`rationale`)) > 0),
  CONSTRAINT `chk_curation_reviewer`
    CHECK (CHAR_LENGTH(TRIM(`reviewer`)) > 0)
) ENGINE=InnoDB;

DELIMITER $$

CREATE TRIGGER `trg_curation_decisions_no_update`
BEFORE UPDATE ON `curation_decisions`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'curation_decisions is append-only; insert a superseding decision';
END$$

CREATE TRIGGER `trg_curation_decisions_no_delete`
BEFORE DELETE ON `curation_decisions`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'curation_decisions is append-only and cannot be deleted';
END$$

DELIMITER ;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('004', 'Candidate discovery, curation audit, transport 12, and complete weapon roles')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
