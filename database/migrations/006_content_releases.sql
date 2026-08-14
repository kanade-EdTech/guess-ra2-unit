-- Guess RA2 Unit - validated, immutable, and atomically activated content releases

USE `guess_ra2_unit`;

ALTER TABLE `content_versions`
  MODIFY COLUMN `status` ENUM('draft', 'validated', 'published', 'retired')
    NOT NULL DEFAULT 'draft',
  ADD COLUMN `validated_at` TIMESTAMP(6) NULL AFTER `source_hash`;

ALTER TABLE `daily_puzzles`
  DROP FOREIGN KEY `fk_daily_puzzles_answer_unit`,
  ADD KEY `ix_daily_puzzles_answer_version` (`answer_unit_id`, `content_version_id`),
  ADD CONSTRAINT `fk_daily_puzzles_answer_version`
    FOREIGN KEY (`answer_unit_id`, `content_version_id`)
    REFERENCES `units` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS `content_required_fields` (
  `field_name` VARCHAR(64) NOT NULL,
  `required_for_answer` BOOLEAN NOT NULL DEFAULT TRUE,
  `description_zh_hans` VARCHAR(255) NOT NULL,
  PRIMARY KEY (`field_name`)
) ENGINE=InnoDB;

INSERT INTO `content_required_fields`
  (`field_name`, `required_for_answer`, `description_zh_hans`)
VALUES
  ('factions', TRUE, '阵营'),
  ('unitType', TRUE, '单位性质'),
  ('transportCapacity', TRUE, '运载量'),
  ('turretType', TRUE, '炮台性质'),
  ('weapons', TRUE, '主武器及部署后武器'),
  ('range', TRUE, '射程'),
  ('dps', TRUE, 'DPS'),
  ('techTier', TRUE, '科技等级'),
  ('footprint', TRUE, '占地面积'),
  ('controlType', TRUE, '可控制类型'),
  ('cost', TRUE, '造价')
ON DUPLICATE KEY UPDATE
  `required_for_answer` = VALUES(`required_for_answer`),
  `description_zh_hans` = VALUES(`description_zh_hans`);

CREATE TABLE IF NOT EXISTS `content_release_manifests` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `channel` VARCHAR(32) NOT NULL DEFAULT 'classic',
  `source_hash` CHAR(64) NOT NULL,
  `parser_version` VARCHAR(64) NOT NULL,
  `converter_version` VARCHAR(64) NOT NULL,
  `override_hash` CHAR(64) NOT NULL,
  `source_file_count` INT UNSIGNED NOT NULL,
  `unit_count` INT UNSIGNED NOT NULL,
  `answer_count` INT UNSIGNED NOT NULL,
  `manifest_hash` CHAR(64) NOT NULL,
  `validated_by` VARCHAR(255) NOT NULL,
  `validated_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_release_manifest_version_channel` (`content_version_id`, `channel`),
  UNIQUE KEY `uq_release_manifest_hash` (`manifest_hash`),
  CONSTRAINT `fk_release_manifest_version`
    FOREIGN KEY (`content_version_id`) REFERENCES `content_versions` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_release_manifest_hashes`
    CHECK (
      `source_hash` REGEXP '^[0-9a-f]{64}$'
      AND `override_hash` REGEXP '^[0-9a-f]{64}$'
      AND `manifest_hash` REGEXP '^[0-9a-f]{64}$'
    ),
  CONSTRAINT `chk_release_manifest_counts`
    CHECK (`source_file_count` > 0 AND `unit_count` > 0 AND `answer_count` > 0),
  CONSTRAINT `chk_release_manifest_versions`
    CHECK (
      CHAR_LENGTH(TRIM(`parser_version`)) > 0
      AND CHAR_LENGTH(TRIM(`converter_version`)) > 0
      AND CHAR_LENGTH(TRIM(`validated_by`)) > 0
    )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `content_release_channels` (
  `channel` VARCHAR(32) NOT NULL,
  `active_content_version_id` BIGINT UNSIGNED NULL,
  `activated_by` VARCHAR(255) NULL,
  `activation_reason` VARCHAR(1024) NULL,
  `activated_at` TIMESTAMP(6) NULL,
  PRIMARY KEY (`channel`),
  CONSTRAINT `fk_release_channel_manifest`
    FOREIGN KEY (`active_content_version_id`, `channel`)
    REFERENCES `content_release_manifests` (`content_version_id`, `channel`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_release_channel_actor`
    CHECK (
      (
        `active_content_version_id` IS NULL
        AND `activated_by` IS NULL
        AND `activation_reason` IS NULL
        AND `activated_at` IS NULL
      )
      OR (
        `active_content_version_id` IS NOT NULL
        AND CHAR_LENGTH(TRIM(`activated_by`)) > 0
        AND CHAR_LENGTH(TRIM(`activation_reason`)) > 0
        AND `activated_at` IS NOT NULL
      )
    )
) ENGINE=InnoDB;

-- The permanent row is also the serialization lock for the very first publish.
INSERT INTO `content_release_channels` (`channel`) VALUES ('classic')
ON DUPLICATE KEY UPDATE `channel` = VALUES(`channel`);

CREATE TABLE IF NOT EXISTS `content_version_transitions` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `channel` VARCHAR(32) NOT NULL DEFAULT 'classic',
  `from_status` ENUM('draft', 'validated', 'published', 'retired') NULL,
  `to_status` ENUM('draft', 'validated', 'published', 'retired') NOT NULL,
  `actor` VARCHAR(255) NOT NULL,
  `reason` VARCHAR(1024) NOT NULL,
  `transitioned_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `ix_version_transition_history` (`content_version_id`, `transitioned_at`),
  CONSTRAINT `fk_version_transition_version`
    FOREIGN KEY (`content_version_id`) REFERENCES `content_versions` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_version_transition_change`
    CHECK (`from_status` IS NULL OR `from_status` <> `to_status`),
  CONSTRAINT `chk_version_transition_audit`
    CHECK (CHAR_LENGTH(TRIM(`actor`)) > 0 AND CHAR_LENGTH(TRIM(`reason`)) > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `content_release_operation_guards` (
  `connection_id` BIGINT UNSIGNED NOT NULL,
  `operation` ENUM('validate', 'activate') NOT NULL,
  `actor` VARCHAR(255) NOT NULL,
  `acquired_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`connection_id`)
) ENGINE=InnoDB;

CREATE OR REPLACE VIEW `v_release_quality_issues` AS
SELECT
  `u`.`content_version_id`,
  `q`.`unit_id`,
  `q`.`unit_key`,
  `q`.`issue`
FROM `v_content_quality_issues` AS `q`
JOIN `units` AS `u` ON `u`.`id` = `q`.`unit_id`

UNION ALL

SELECT
  `u`.`content_version_id`,
  `u`.`id`,
  `u`.`unit_key`,
  CONCAT('missing_field_evidence:', `rf`.`field_name`)
FROM `units` AS `u`
JOIN `content_required_fields` AS `rf`
  ON `rf`.`required_for_answer` = TRUE
LEFT JOIN `unit_field_evidence` AS `ufe`
  ON `ufe`.`unit_id` = `u`.`id`
 AND `ufe`.`field_name` = `rf`.`field_name`
WHERE `u`.`answer_eligible` = TRUE
  AND `ufe`.`id` IS NULL

UNION ALL

SELECT
  `u`.`content_version_id`,
  `u`.`id`,
  `u`.`unit_key`,
  'missing_source_variant'
FROM `units` AS `u`
LEFT JOIN `unit_source_variants` AS `usv` ON `usv`.`unit_id` = `u`.`id`
WHERE `u`.`answer_eligible` = TRUE
GROUP BY `u`.`content_version_id`, `u`.`id`, `u`.`unit_key`
HAVING COUNT(`usv`.`id`) = 0

UNION ALL

SELECT
  `u`.`content_version_id`,
  `u`.`id`,
  `u`.`unit_key`,
  CONCAT('unresolved_candidate_field:', `cfv`.`field_name`)
FROM `units` AS `u`
JOIN `candidate_objects` AS `co` ON `co`.`promoted_unit_id` = `u`.`id`
JOIN `candidate_field_values` AS `cfv`
  ON `cfv`.`candidate_id` = `co`.`id`
 AND `cfv`.`confidence` = 'manual-required'
WHERE `u`.`answer_eligible` = TRUE
  AND NOT EXISTS (
    SELECT 1
    FROM `curation_decisions` AS `cd`
    WHERE `cd`.`candidate_id` = `co`.`id`
      AND `cd`.`field_name` = `cfv`.`field_name`
      AND `cd`.`decision` IN ('approve', 'override')
  );

CREATE OR REPLACE VIEW `v_active_game_units` AS
SELECT `rc`.`active_content_version_id` AS `content_version_id`, `g`.*
FROM `v_game_units` AS `g`
JOIN `content_versions` AS `cv` ON `cv`.`version_key` = `g`.`content_version`
JOIN `content_release_channels` AS `rc`
  ON `rc`.`active_content_version_id` = `cv`.`id`
 AND `rc`.`channel` = 'classic';

CREATE OR REPLACE VIEW `v_active_answer_pool` AS
SELECT `g`.*
FROM `v_active_game_units` AS `g`
WHERE `g`.`answer_eligible` = TRUE
  AND `g`.`guessable` = TRUE
  AND `g`.`curation_status` = 'approved';

CREATE OR REPLACE VIEW `v_active_unit_aliases` AS
SELECT
  `rc`.`active_content_version_id` AS `content_version_id`,
  `a`.`unit_id`,
  `u`.`unit_key`,
  `a`.`locale`,
  `a`.`alias`,
  `a`.`normalized_alias`,
  `a`.`alias_type`
FROM `content_release_channels` AS `rc`
JOIN `units` AS `u` ON `u`.`content_version_id` = `rc`.`active_content_version_id`
JOIN `unit_aliases` AS `a` ON `a`.`unit_id` = `u`.`id`
WHERE `rc`.`channel` = 'classic'
  AND `u`.`guessable` = TRUE
  AND `u`.`curation_status` = 'approved';

DELIMITER $$

CREATE PROCEDURE `sp_assert_content_version_editable`(IN `p_content_version_id` BIGINT UNSIGNED)
SQL SECURITY DEFINER
READS SQL DATA
BEGIN
  IF EXISTS (
    SELECT 1 FROM `content_versions`
    WHERE `id` = `p_content_version_id`
      AND `status` IN ('validated', 'published', 'retired')
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'validated, published, and retired content is immutable';
  END IF;
END$$

CREATE PROCEDURE `sp_assert_unit_editable`(IN `p_unit_id` BIGINT UNSIGNED)
SQL SECURITY DEFINER
READS SQL DATA
BEGIN
  IF EXISTS (
    SELECT 1
    FROM `units` AS `u`
    JOIN `content_versions` AS `cv` ON `cv`.`id` = `u`.`content_version_id`
    WHERE `u`.`id` = `p_unit_id`
      AND `cv`.`status` IN ('validated', 'published', 'retired')
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'unit data in a frozen content version is immutable';
  END IF;
END$$

CREATE PROCEDURE `sp_assert_source_file_editable`(IN `p_source_file_id` BIGINT UNSIGNED)
SQL SECURITY DEFINER
READS SQL DATA
BEGIN
  IF EXISTS (
    SELECT 1
    FROM `source_files` AS `sf`
    JOIN `content_versions` AS `cv` ON `cv`.`id` = `sf`.`content_version_id`
    WHERE `sf`.`id` = `p_source_file_id`
      AND `cv`.`status` IN ('validated', 'published', 'retired')
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'source data in a frozen content version is immutable';
  END IF;
END$$

CREATE PROCEDURE `sp_assert_section_editable`(IN `p_section_id` BIGINT UNSIGNED)
SQL SECURITY DEFINER
READS SQL DATA
BEGIN
  IF EXISTS (
    SELECT 1
    FROM `raw_ini_sections` AS `ris`
    JOIN `source_files` AS `sf` ON `sf`.`id` = `ris`.`source_file_id`
    JOIN `content_versions` AS `cv` ON `cv`.`id` = `sf`.`content_version_id`
    WHERE `ris`.`id` = `p_section_id`
      AND `cv`.`status` IN ('validated', 'published', 'retired')
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'raw INI data in a frozen content version is immutable';
  END IF;
END$$

CREATE PROCEDURE `sp_assert_candidate_editable`(IN `p_candidate_id` BIGINT UNSIGNED)
SQL SECURITY DEFINER
READS SQL DATA
BEGIN
  IF EXISTS (
    SELECT 1
    FROM `candidate_objects` AS `co`
    JOIN `content_versions` AS `cv` ON `cv`.`id` = `co`.`content_version_id`
    WHERE `co`.`id` = `p_candidate_id`
      AND `cv`.`status` IN ('validated', 'published', 'retired')
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'candidate data in a frozen content version is immutable';
  END IF;
END$$

CREATE PROCEDURE `sp_validate_content_version`(
  IN `p_content_version_id` BIGINT UNSIGNED,
  IN `p_parser_version` VARCHAR(64),
  IN `p_converter_version` VARCHAR(64),
  IN `p_override_hash` CHAR(64),
  IN `p_actor` VARCHAR(255),
  IN `p_reason` VARCHAR(1024)
)
SQL SECURITY DEFINER
MODIFIES SQL DATA
BEGIN
  DECLARE `v_status` VARCHAR(16);
  DECLARE `v_source_hash` CHAR(64);
  DECLARE `v_source_file_count` INT UNSIGNED;
  DECLARE `v_unit_count` INT UNSIGNED;
  DECLARE `v_answer_count` INT UNSIGNED;
  DECLARE `v_issue_count` INT UNSIGNED;
  DECLARE `v_manifest_hash` CHAR(64);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF CHAR_LENGTH(TRIM(COALESCE(`p_parser_version`, ''))) = 0
    OR CHAR_LENGTH(TRIM(COALESCE(`p_converter_version`, ''))) = 0
    OR CHAR_LENGTH(TRIM(COALESCE(`p_actor`, ''))) = 0
    OR CHAR_LENGTH(TRIM(COALESCE(`p_reason`, ''))) = 0
    OR `p_override_hash` IS NULL
    OR `p_override_hash` NOT REGEXP '^[0-9a-f]{64}$'
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'validator versions, actor, reason, and SHA-256 override hash are required';
  END IF;

  START TRANSACTION;

  INSERT INTO `content_release_operation_guards`
    (`connection_id`, `operation`, `actor`)
  VALUES (CONNECTION_ID(), 'validate', `p_actor`);

  SELECT `status`, `source_hash`
    INTO `v_status`, `v_source_hash`
  FROM `content_versions`
  WHERE `id` = `p_content_version_id`
  FOR UPDATE;

  IF `v_status` <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'only a draft content version can be validated';
  END IF;

  IF `v_source_hash` IS NULL OR `v_source_hash` NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content version requires a lowercase SHA-256 source hash';
  END IF;

  SELECT COUNT(*) INTO `v_source_file_count`
  FROM `source_files`
  WHERE `content_version_id` = `p_content_version_id`;

  SELECT COUNT(*) INTO `v_unit_count`
  FROM `units`
  WHERE `content_version_id` = `p_content_version_id`;

  SELECT COUNT(*) INTO `v_answer_count`
  FROM `units`
  WHERE `content_version_id` = `p_content_version_id`
    AND `answer_eligible` = TRUE;

  SELECT COUNT(*) INTO `v_issue_count`
  FROM `v_release_quality_issues`
  WHERE `content_version_id` = `p_content_version_id`;

  IF `v_source_file_count` = 0 OR `v_unit_count` = 0 OR `v_answer_count` = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'release requires at least one source file, unit, and eligible answer';
  END IF;

  IF `v_issue_count` > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'release quality gate failed; inspect v_release_quality_issues';
  END IF;

  SET `v_manifest_hash` = SHA2(CONCAT_WS(
    '|',
    `p_content_version_id`,
    'classic',
    `v_source_hash`,
    `p_parser_version`,
    `p_converter_version`,
    `p_override_hash`,
    `v_source_file_count`,
    `v_unit_count`,
    `v_answer_count`
  ), 256);

  INSERT INTO `content_release_manifests` (
    `content_version_id`, `channel`, `source_hash`, `parser_version`,
    `converter_version`, `override_hash`, `source_file_count`, `unit_count`,
    `answer_count`, `manifest_hash`, `validated_by`
  ) VALUES (
    `p_content_version_id`, 'classic', `v_source_hash`, `p_parser_version`,
    `p_converter_version`, `p_override_hash`, `v_source_file_count`, `v_unit_count`,
    `v_answer_count`, `v_manifest_hash`, `p_actor`
  );

  UPDATE `content_versions`
  SET `status` = 'validated', `validated_at` = CURRENT_TIMESTAMP(6)
  WHERE `id` = `p_content_version_id`;

  INSERT INTO `content_version_transitions` (
    `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
  ) VALUES (
    `p_content_version_id`, 'classic', 'draft', 'validated', `p_actor`, `p_reason`
  );

  DELETE FROM `content_release_operation_guards`
  WHERE `connection_id` = CONNECTION_ID();

  COMMIT;
END$$

CREATE PROCEDURE `sp_activate_content_version`(
  IN `p_content_version_id` BIGINT UNSIGNED,
  IN `p_actor` VARCHAR(255),
  IN `p_reason` VARCHAR(1024)
)
SQL SECURITY DEFINER
MODIFIES SQL DATA
BEGIN
  DECLARE `v_target_status` VARCHAR(16);
  DECLARE `v_current_version_id` BIGINT UNSIGNED DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF CHAR_LENGTH(TRIM(COALESCE(`p_actor`, ''))) = 0
    OR CHAR_LENGTH(TRIM(COALESCE(`p_reason`, ''))) = 0
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'activation actor and reason are required';
  END IF;

  START TRANSACTION;

  INSERT INTO `content_release_operation_guards`
    (`connection_id`, `operation`, `actor`)
  VALUES (CONNECTION_ID(), 'activate', `p_actor`);

  SELECT `status` INTO `v_target_status`
  FROM `content_versions`
  WHERE `id` = `p_content_version_id`
  FOR UPDATE;

  IF `v_target_status` NOT IN ('validated', 'published', 'retired') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'only a validated or previously released version can be activated';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM `content_release_manifests`
    WHERE `content_version_id` = `p_content_version_id`
      AND `channel` = 'classic'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'activation requires an immutable classic release manifest';
  END IF;

  IF EXISTS (
    SELECT 1 FROM `v_release_quality_issues`
    WHERE `content_version_id` = `p_content_version_id`
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'activation quality gate failed';
  END IF;

  SELECT `active_content_version_id` INTO `v_current_version_id`
  FROM `content_release_channels`
  WHERE `channel` = 'classic'
  FOR UPDATE;

  IF `v_current_version_id` = `p_content_version_id` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'requested content version is already active';
  END IF;

  IF `v_current_version_id` IS NOT NULL THEN
    UPDATE `content_versions`
    SET `status` = 'retired'
    WHERE `id` = `v_current_version_id`;

    INSERT INTO `content_version_transitions` (
      `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
    ) VALUES (
      `v_current_version_id`, 'classic', 'published', 'retired', `p_actor`, `p_reason`
    );
  END IF;

  UPDATE `content_versions`
  SET `status` = 'published', `published_at` = CURRENT_TIMESTAMP(6)
  WHERE `id` = `p_content_version_id`;

  INSERT INTO `content_version_transitions` (
    `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
  ) VALUES (
    `p_content_version_id`, 'classic', `v_target_status`, 'published', `p_actor`, `p_reason`
  );

  INSERT INTO `content_release_channels` (
    `channel`, `active_content_version_id`, `activated_by`, `activation_reason`, `activated_at`
  ) VALUES (
    'classic', `p_content_version_id`, `p_actor`, `p_reason`, CURRENT_TIMESTAMP(6)
  )
  ON DUPLICATE KEY UPDATE
    `active_content_version_id` = VALUES(`active_content_version_id`),
    `activated_by` = VALUES(`activated_by`),
    `activation_reason` = VALUES(`activation_reason`),
    `activated_at` = VALUES(`activated_at`);

  DELETE FROM `content_release_operation_guards`
  WHERE `connection_id` = CONNECTION_ID();
  COMMIT;
END$$

CREATE TRIGGER `trg_content_versions_status_guard`
BEFORE UPDATE ON `content_versions`
FOR EACH ROW
BEGIN
  IF `OLD`.`status` IN ('validated', 'published', 'retired')
    AND NOT EXISTS (
      SELECT 1 FROM `content_release_operation_guards`
      WHERE `connection_id` = CONNECTION_ID()
    )
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'frozen content versions are immutable';
  END IF;

  IF (
    NOT (`OLD`.`status` <=> `NEW`.`status`)
    OR NOT (`OLD`.`validated_at` <=> `NEW`.`validated_at`)
    OR NOT (`OLD`.`published_at` <=> `NEW`.`published_at`)
  ) AND NOT EXISTS (
    SELECT 1 FROM `content_release_operation_guards`
    WHERE `connection_id` = CONNECTION_ID()
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content status timestamps may only change through release procedures';
  END IF;
END$$

CREATE TRIGGER `trg_content_versions_frozen_delete`
BEFORE DELETE ON `content_versions`
FOR EACH ROW
BEGIN
  IF `OLD`.`status` IN ('validated', 'published', 'retired') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'frozen content versions cannot be deleted';
  END IF;
END$$

CREATE TRIGGER `trg_release_manifest_insert_guard`
BEFORE INSERT ON `content_release_manifests`
FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM `content_release_operation_guards`
    WHERE `connection_id` = CONNECTION_ID() AND `operation` = 'validate'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'release manifests may only be created by validation';
  END IF;
END$$

CREATE TRIGGER `trg_release_manifest_no_update`
BEFORE UPDATE ON `content_release_manifests`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'release manifests are immutable';
END$$

CREATE TRIGGER `trg_release_manifest_no_delete`
BEFORE DELETE ON `content_release_manifests`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'release manifests are immutable';
END$$

CREATE TRIGGER `trg_version_transition_no_update`
BEFORE UPDATE ON `content_version_transitions`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'content version transitions are append-only';
END$$

CREATE TRIGGER `trg_version_transition_no_delete`
BEFORE DELETE ON `content_version_transitions`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'content version transitions are append-only';
END$$

CREATE TRIGGER `trg_daily_puzzles_release_guard`
BEFORE INSERT ON `daily_puzzles`
FOR EACH ROW
BEGIN
  IF `NEW`.`mode` <> 'classic' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'v1 release model only supports the classic puzzle channel';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM `content_release_channels` AS `rc`
    JOIN `content_versions` AS `cv`
      ON `cv`.`id` = `rc`.`active_content_version_id`
    JOIN `units` AS `u`
      ON `u`.`id` = `NEW`.`answer_unit_id`
     AND `u`.`content_version_id` = `NEW`.`content_version_id`
    WHERE `rc`.`channel` = 'classic'
      AND `rc`.`active_content_version_id` = `NEW`.`content_version_id`
      AND `cv`.`status` = 'published'
      AND `cv`.`ruleset_version` = `NEW`.`ruleset_version`
      AND `u`.`answer_eligible` = TRUE
      AND `u`.`curation_status` = 'approved'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'daily puzzle answer must belong to the active published answer pool';
  END IF;
END$$

CREATE TRIGGER `trg_daily_puzzles_no_update`
BEFORE UPDATE ON `daily_puzzles`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'daily puzzles are immutable; create an audited replacement workflow';
END$$

CREATE TRIGGER `trg_daily_puzzles_no_delete`
BEFORE DELETE ON `daily_puzzles`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'daily puzzles are immutable and cannot be deleted';
END$$

CREATE TRIGGER `trg_units_frozen_insert`
BEFORE INSERT ON `units`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`)$$

CREATE TRIGGER `trg_units_frozen_update`
BEFORE UPDATE ON `units`
FOR EACH ROW
BEGIN
  CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`);
  CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`);
END$$

CREATE TRIGGER `trg_units_frozen_delete`
BEFORE DELETE ON `units`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`)$$

CREATE TRIGGER `trg_source_files_frozen_insert`
BEFORE INSERT ON `source_files`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`)$$

CREATE TRIGGER `trg_source_files_frozen_update`
BEFORE UPDATE ON `source_files`
FOR EACH ROW
BEGIN
  CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`);
  CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`);
END$$

CREATE TRIGGER `trg_source_files_frozen_delete`
BEFORE DELETE ON `source_files`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`)$$

CREATE TRIGGER `trg_raw_sections_frozen_insert`
BEFORE INSERT ON `raw_ini_sections`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`)$$

CREATE TRIGGER `trg_raw_sections_frozen_update`
BEFORE UPDATE ON `raw_ini_sections`
FOR EACH ROW
BEGIN
  CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`);
  CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`);
END$$

CREATE TRIGGER `trg_raw_sections_frozen_delete`
BEFORE DELETE ON `raw_ini_sections`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`)$$

CREATE TRIGGER `trg_raw_properties_frozen_insert`
BEFORE INSERT ON `raw_ini_properties`
FOR EACH ROW CALL `sp_assert_section_editable`(`NEW`.`section_id`)$$

CREATE TRIGGER `trg_raw_properties_frozen_update`
BEFORE UPDATE ON `raw_ini_properties`
FOR EACH ROW
BEGIN
  CALL `sp_assert_section_editable`(`OLD`.`section_id`);
  CALL `sp_assert_section_editable`(`NEW`.`section_id`);
END$$

CREATE TRIGGER `trg_raw_properties_frozen_delete`
BEFORE DELETE ON `raw_ini_properties`
FOR EACH ROW CALL `sp_assert_section_editable`(`OLD`.`section_id`)$$

CREATE TRIGGER `trg_raw_lines_frozen_insert`
BEFORE INSERT ON `raw_ini_lines`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`)$$

CREATE TRIGGER `trg_raw_lines_frozen_update`
BEFORE UPDATE ON `raw_ini_lines`
FOR EACH ROW
BEGIN
  CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`);
  CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`);
END$$

CREATE TRIGGER `trg_raw_lines_frozen_delete`
BEFORE DELETE ON `raw_ini_lines`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`)$$

CREATE TRIGGER `trg_raw_diagnostics_frozen_insert`
BEFORE INSERT ON `raw_ini_diagnostics`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`)$$

CREATE TRIGGER `trg_raw_diagnostics_frozen_update`
BEFORE UPDATE ON `raw_ini_diagnostics`
FOR EACH ROW
BEGIN
  CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`);
  CALL `sp_assert_source_file_editable`(`NEW`.`source_file_id`);
END$$

CREATE TRIGGER `trg_raw_diagnostics_frozen_delete`
BEFORE DELETE ON `raw_ini_diagnostics`
FOR EACH ROW CALL `sp_assert_source_file_editable`(`OLD`.`source_file_id`)$$

CREATE TRIGGER `trg_candidates_frozen_insert`
BEFORE INSERT ON `candidate_objects`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`)$$

CREATE TRIGGER `trg_candidates_frozen_update`
BEFORE UPDATE ON `candidate_objects`
FOR EACH ROW
BEGIN
  CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`);
  CALL `sp_assert_content_version_editable`(`NEW`.`content_version_id`);
END$$

CREATE TRIGGER `trg_candidates_frozen_delete`
BEFORE DELETE ON `candidate_objects`
FOR EACH ROW CALL `sp_assert_content_version_editable`(`OLD`.`content_version_id`)$$

CREATE TRIGGER `trg_candidate_fields_frozen_insert`
BEFORE INSERT ON `candidate_field_values`
FOR EACH ROW CALL `sp_assert_candidate_editable`(`NEW`.`candidate_id`)$$

CREATE TRIGGER `trg_candidate_fields_frozen_update`
BEFORE UPDATE ON `candidate_field_values`
FOR EACH ROW
BEGIN
  CALL `sp_assert_candidate_editable`(`OLD`.`candidate_id`);
  CALL `sp_assert_candidate_editable`(`NEW`.`candidate_id`);
END$$

CREATE TRIGGER `trg_candidate_fields_frozen_delete`
BEFORE DELETE ON `candidate_field_values`
FOR EACH ROW CALL `sp_assert_candidate_editable`(`OLD`.`candidate_id`)$$

CREATE TRIGGER `trg_curation_decisions_frozen_insert`
BEFORE INSERT ON `curation_decisions`
FOR EACH ROW CALL `sp_assert_candidate_editable`(`NEW`.`candidate_id`)$$

CREATE TRIGGER `trg_unit_factions_frozen_insert`
BEFORE INSERT ON `unit_factions`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_factions_frozen_update`
BEFORE UPDATE ON `unit_factions`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_factions_frozen_delete`
BEFORE DELETE ON `unit_factions`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

CREATE TRIGGER `trg_unit_aliases_frozen_insert`
BEFORE INSERT ON `unit_aliases`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_aliases_frozen_update`
BEFORE UPDATE ON `unit_aliases`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_aliases_frozen_delete`
BEFORE DELETE ON `unit_aliases`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

CREATE TRIGGER `trg_unit_weapons_frozen_insert`
BEFORE INSERT ON `unit_weapons`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_weapons_frozen_update`
BEFORE UPDATE ON `unit_weapons`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_weapons_frozen_delete`
BEFORE DELETE ON `unit_weapons`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

CREATE TRIGGER `trg_unit_source_refs_frozen_insert`
BEFORE INSERT ON `unit_source_refs`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_source_refs_frozen_update`
BEFORE UPDATE ON `unit_source_refs`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_source_refs_frozen_delete`
BEFORE DELETE ON `unit_source_refs`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

CREATE TRIGGER `trg_unit_source_variants_frozen_insert`
BEFORE INSERT ON `unit_source_variants`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_source_variants_frozen_update`
BEFORE UPDATE ON `unit_source_variants`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_source_variants_frozen_delete`
BEFORE DELETE ON `unit_source_variants`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

CREATE TRIGGER `trg_unit_field_evidence_frozen_insert`
BEFORE INSERT ON `unit_field_evidence`
FOR EACH ROW CALL `sp_assert_unit_editable`(`NEW`.`unit_id`)$$

CREATE TRIGGER `trg_unit_field_evidence_frozen_update`
BEFORE UPDATE ON `unit_field_evidence`
FOR EACH ROW
BEGIN
  CALL `sp_assert_unit_editable`(`OLD`.`unit_id`);
  CALL `sp_assert_unit_editable`(`NEW`.`unit_id`);
END$$

CREATE TRIGGER `trg_unit_field_evidence_frozen_delete`
BEFORE DELETE ON `unit_field_evidence`
FOR EACH ROW CALL `sp_assert_unit_editable`(`OLD`.`unit_id`)$$

DELIMITER ;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('006', 'Immutable release manifests, validation gate, and atomic classic activation')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
