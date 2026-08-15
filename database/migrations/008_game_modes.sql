-- Guess RA2 Unit - explicit RA2 / Yuri's Revenge game-mode releases
--
-- Migration policy:
--   * Existing content_versions, daily_puzzles, and daily_aggregates are left
--     with game_mode = NULL.  They are historical/legacy records, not RA2 or YR.
--   * New content versions must declare exactly one supported game_mode before
--     importing their rules source.  Re-import unknown history into a fresh,
--     explicitly mode-keyed version instead of guessing a mode in SQL.

USE `guess_ra2_unit`;

CREATE TABLE IF NOT EXISTS `game_modes` (
  `game_mode` VARCHAR(32) NOT NULL,
  `label_zh_hans` VARCHAR(64) NOT NULL,
  `label_en` VARCHAR(64) NOT NULL,
  `rules_file_name` VARCHAR(255) NOT NULL,
  `expected_edition` ENUM('ra2', 'yuris-revenge') NOT NULL,
  PRIMARY KEY (`game_mode`),
  UNIQUE KEY `uq_game_modes_rules_file` (`rules_file_name`),
  CONSTRAINT `chk_game_modes_supported_key`
    CHECK (`game_mode` IN ('ra2', 'yr'))
) ENGINE=InnoDB;

INSERT INTO `game_modes`
  (`game_mode`, `label_zh_hans`, `label_en`, `rules_file_name`, `expected_edition`)
VALUES
  ('ra2', '原版', 'Red Alert 2', 'rules.ini', 'ra2'),
  ('yr', '尤里的复仇', 'Yuri''s Revenge', 'rulesmd.ini', 'yuris-revenge')
ON DUPLICATE KEY UPDATE
  `label_zh_hans` = VALUES(`label_zh_hans`),
  `label_en` = VALUES(`label_en`),
  `rules_file_name` = VALUES(`rules_file_name`),
  `expected_edition` = VALUES(`expected_edition`);

-- A content version is deliberately a single-mode release unit.  NULL is kept
-- only for pre-008 history so that no historical classic record is fabricated
-- as RA2 or YR by this migration.
ALTER TABLE `content_versions`
  ADD COLUMN `game_mode` VARCHAR(32) NULL AFTER `ruleset_version`,
  ADD UNIQUE KEY `uq_content_versions_id_game_mode` (`id`, `game_mode`),
  ADD KEY `ix_content_versions_game_mode_status` (`game_mode`, `status`),
  ADD CONSTRAINT `fk_content_versions_game_mode`
    FOREIGN KEY (`game_mode`) REFERENCES `game_modes` (`game_mode`)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE `daily_puzzles`
  ADD COLUMN `game_mode` VARCHAR(32) NULL AFTER `mode`,
  MODIFY COLUMN `mode` VARCHAR(32) NOT NULL DEFAULT 'classic'
    COMMENT 'Legacy channel only; new records must use game_mode',
  DROP INDEX `uq_daily_puzzles_day`,
  ADD UNIQUE KEY `uq_daily_puzzles_date_mode_version`
    (`puzzle_date`, `game_mode`, `content_version_id`),
  ADD UNIQUE KEY `uq_daily_puzzles_id_game_mode` (`id`, `game_mode`),
  ADD KEY `ix_daily_puzzles_game_mode` (`game_mode`, `puzzle_date`),
  ADD CONSTRAINT `fk_daily_puzzles_game_mode`
    FOREIGN KEY (`game_mode`) REFERENCES `game_modes` (`game_mode`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_daily_puzzles_content_version_game_mode`
    FOREIGN KEY (`content_version_id`, `game_mode`)
    REFERENCES `content_versions` (`id`, `game_mode`)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE `daily_aggregates`
  ADD COLUMN `game_mode` VARCHAR(32) NULL AFTER `puzzle_id`,
  ADD KEY `ix_daily_aggregates_game_mode` (`game_mode`),
  ADD CONSTRAINT `fk_daily_aggregates_game_mode`
    FOREIGN KEY (`game_mode`) REFERENCES `game_modes` (`game_mode`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT `fk_daily_aggregates_puzzle_game_mode`
    FOREIGN KEY (`puzzle_id`, `game_mode`)
    REFERENCES `daily_puzzles` (`id`, `game_mode`)
    ON UPDATE RESTRICT ON DELETE CASCADE;

-- Reuse the immutable manifest/channel mechanism, but give each game mode an
-- independent active pointer.  The old classic channel remains solely for
-- pre-008 history and is not a playable RA2/YR mode.
INSERT INTO `content_release_channels` (`channel`)
VALUES ('ra2'), ('yr')
ON DUPLICATE KEY UPDATE `channel` = VALUES(`channel`);

DROP TRIGGER IF EXISTS `trg_daily_puzzles_release_guard`;

DELIMITER $$

CREATE TRIGGER `trg_content_versions_game_mode_insert`
BEFORE INSERT ON `content_versions`
FOR EACH ROW
BEGIN
  IF `NEW`.`game_mode` IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'new content versions require an explicit game_mode';
  END IF;
END$$

CREATE TRIGGER `trg_content_versions_game_mode_update`
BEFORE UPDATE ON `content_versions`
FOR EACH ROW
BEGIN
  IF NOT (`OLD`.`game_mode` <=> `NEW`.`game_mode`) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content version game_mode is immutable; create a replacement version';
  END IF;
END$$

CREATE TRIGGER `trg_source_files_game_mode_guard`
BEFORE INSERT ON `source_files`
FOR EACH ROW
BEGIN
  IF `NEW`.`source_type` = 'rules'
    AND NOT EXISTS (
      SELECT 1
      FROM `content_versions` AS `cv`
      JOIN `game_modes` AS `gm` ON `gm`.`game_mode` = `cv`.`game_mode`
      WHERE `cv`.`id` = `NEW`.`content_version_id`
        AND `gm`.`rules_file_name` = `NEW`.`file_name`
        AND `gm`.`expected_edition` = `NEW`.`edition`
    )
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rules source file does not match content version game_mode';
  END IF;
END$$

CREATE TRIGGER `trg_source_files_game_mode_update_guard`
BEFORE UPDATE ON `source_files`
FOR EACH ROW
BEGIN
  IF `NEW`.`source_type` = 'rules'
    AND NOT EXISTS (
      SELECT 1
      FROM `content_versions` AS `cv`
      JOIN `game_modes` AS `gm` ON `gm`.`game_mode` = `cv`.`game_mode`
      WHERE `cv`.`id` = `NEW`.`content_version_id`
        AND `gm`.`rules_file_name` = `NEW`.`file_name`
        AND `gm`.`expected_edition` = `NEW`.`edition`
    )
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'rules source file does not match content version game_mode';
  END IF;
END$$

CREATE TRIGGER `trg_daily_puzzles_game_mode_release_guard`
BEFORE INSERT ON `daily_puzzles`
FOR EACH ROW
BEGIN
  IF `NEW`.`game_mode` IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'new daily puzzles require an explicit game_mode';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM `content_release_channels` AS `rc`
    JOIN `content_versions` AS `cv`
      ON `cv`.`id` = `rc`.`active_content_version_id`
     AND `cv`.`game_mode` = `NEW`.`game_mode`
    JOIN `units` AS `u`
      ON `u`.`id` = `NEW`.`answer_unit_id`
     AND `u`.`content_version_id` = `NEW`.`content_version_id`
    WHERE `rc`.`channel` = `NEW`.`game_mode`
      AND `rc`.`active_content_version_id` = `NEW`.`content_version_id`
      AND `cv`.`status` = 'published'
      AND `cv`.`ruleset_version` = `NEW`.`ruleset_version`
      AND `u`.`answer_eligible` = TRUE
      AND `u`.`guessable` = TRUE
      AND `u`.`curation_status` = 'approved'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'daily puzzle answer must belong to the matching active mode answer pool';
  END IF;
END$$

CREATE TRIGGER `trg_daily_aggregates_game_mode_insert`
BEFORE INSERT ON `daily_aggregates`
FOR EACH ROW
BEGIN
  IF `NEW`.`game_mode` IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'new daily aggregates require an explicit game_mode';
  END IF;
END$$

CREATE TRIGGER `trg_daily_aggregates_game_mode_update`
BEFORE UPDATE ON `daily_aggregates`
FOR EACH ROW
BEGIN
  IF `NEW`.`game_mode` IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'legacy daily aggregates are read-only; write a mode-keyed replacement';
  END IF;
END$$

CREATE PROCEDURE `sp_validate_game_mode_content_version`(
  IN `p_game_mode` VARCHAR(32),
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
  DECLARE `v_content_game_mode` VARCHAR(32);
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

  IF NOT EXISTS (SELECT 1 FROM `game_modes` WHERE `game_mode` = `p_game_mode`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'unsupported game_mode';
  END IF;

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

  SELECT `status`, `game_mode`, `source_hash`
    INTO `v_status`, `v_content_game_mode`, `v_source_hash`
  FROM `content_versions`
  WHERE `id` = `p_content_version_id`
  FOR UPDATE;

  IF `v_status` <> 'draft' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'only a draft content version can be validated';
  END IF;

  IF NOT (`v_content_game_mode` <=> `p_game_mode`) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content version game_mode does not match requested release mode';
  END IF;

  IF `v_source_hash` IS NULL OR `v_source_hash` NOT REGEXP '^[0-9a-f]{64}$' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content version requires a lowercase SHA-256 source hash';
  END IF;

  SELECT COUNT(*) INTO `v_source_file_count`
  FROM `source_files` AS `sf`
  JOIN `game_modes` AS `gm` ON `gm`.`game_mode` = `p_game_mode`
  WHERE `sf`.`content_version_id` = `p_content_version_id`
    AND `sf`.`source_type` = 'rules'
    AND `sf`.`file_name` = `gm`.`rules_file_name`
    AND `sf`.`edition` = `gm`.`expected_edition`;

  SELECT COUNT(*) INTO `v_unit_count`
  FROM `units`
  WHERE `content_version_id` = `p_content_version_id`;

  SELECT COUNT(*) INTO `v_answer_count`
  FROM `units`
  WHERE `content_version_id` = `p_content_version_id`
    AND `answer_eligible` = TRUE
    AND `guessable` = TRUE
    AND `curation_status` = 'approved';

  SELECT COUNT(*) INTO `v_issue_count`
  FROM `v_release_quality_issues`
  WHERE `content_version_id` = `p_content_version_id`;

  IF `v_source_file_count` <> 1 OR `v_unit_count` = 0 OR `v_answer_count` = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'mode release requires exactly one matching rules source, unit, and approved answer';
  END IF;

  IF `v_issue_count` > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'mode release quality gate failed; inspect v_release_quality_issues';
  END IF;

  SET `v_manifest_hash` = SHA2(CONCAT_WS(
    '|', `p_content_version_id`, `p_game_mode`, `v_source_hash`,
    `p_parser_version`, `p_converter_version`, `p_override_hash`,
    `v_source_file_count`, `v_unit_count`, `v_answer_count`
  ), 256);

  INSERT INTO `content_release_manifests` (
    `content_version_id`, `channel`, `source_hash`, `parser_version`,
    `converter_version`, `override_hash`, `source_file_count`, `unit_count`,
    `answer_count`, `manifest_hash`, `validated_by`
  ) VALUES (
    `p_content_version_id`, `p_game_mode`, `v_source_hash`, `p_parser_version`,
    `p_converter_version`, `p_override_hash`, `v_source_file_count`, `v_unit_count`,
    `v_answer_count`, `v_manifest_hash`, `p_actor`
  );

  UPDATE `content_versions`
  SET `status` = 'validated', `validated_at` = CURRENT_TIMESTAMP(6)
  WHERE `id` = `p_content_version_id`;

  INSERT INTO `content_version_transitions` (
    `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
  ) VALUES (
    `p_content_version_id`, `p_game_mode`, 'draft', 'validated', `p_actor`, `p_reason`
  );

  DELETE FROM `content_release_operation_guards`
  WHERE `connection_id` = CONNECTION_ID();

  COMMIT;
END$$

CREATE PROCEDURE `sp_activate_game_mode_content_version`(
  IN `p_game_mode` VARCHAR(32),
  IN `p_content_version_id` BIGINT UNSIGNED,
  IN `p_actor` VARCHAR(255),
  IN `p_reason` VARCHAR(1024)
)
SQL SECURITY DEFINER
MODIFIES SQL DATA
BEGIN
  DECLARE `v_target_status` VARCHAR(16);
  DECLARE `v_target_game_mode` VARCHAR(32);
  DECLARE `v_current_version_id` BIGINT UNSIGNED DEFAULT NULL;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF NOT EXISTS (SELECT 1 FROM `game_modes` WHERE `game_mode` = `p_game_mode`) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'unsupported game_mode';
  END IF;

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

  SELECT `status`, `game_mode`
    INTO `v_target_status`, `v_target_game_mode`
  FROM `content_versions`
  WHERE `id` = `p_content_version_id`
  FOR UPDATE;

  IF `v_target_status` NOT IN ('validated', 'published', 'retired') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'only a validated or previously released version can be activated';
  END IF;

  IF NOT (`v_target_game_mode` <=> `p_game_mode`) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'content version game_mode does not match requested activation mode';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM `content_release_manifests`
    WHERE `content_version_id` = `p_content_version_id`
      AND `channel` = `p_game_mode`
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'activation requires an immutable matching mode release manifest';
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
  WHERE `channel` = `p_game_mode`
  FOR UPDATE;

  IF `v_current_version_id` = `p_content_version_id` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'requested content version is already active for this game_mode';
  END IF;

  IF `v_current_version_id` IS NOT NULL THEN
    UPDATE `content_versions`
    SET `status` = 'retired'
    WHERE `id` = `v_current_version_id`;

    INSERT INTO `content_version_transitions` (
      `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
    ) VALUES (
      `v_current_version_id`, `p_game_mode`, 'published', 'retired', `p_actor`, `p_reason`
    );
  END IF;

  UPDATE `content_versions`
  SET `status` = 'published', `published_at` = CURRENT_TIMESTAMP(6)
  WHERE `id` = `p_content_version_id`;

  INSERT INTO `content_version_transitions` (
    `content_version_id`, `channel`, `from_status`, `to_status`, `actor`, `reason`
  ) VALUES (
    `p_content_version_id`, `p_game_mode`, `v_target_status`, 'published', `p_actor`, `p_reason`
  );

  UPDATE `content_release_channels`
  SET `active_content_version_id` = `p_content_version_id`,
      `activated_by` = `p_actor`,
      `activation_reason` = `p_reason`,
      `activated_at` = CURRENT_TIMESTAMP(6)
  WHERE `channel` = `p_game_mode`;

  DELETE FROM `content_release_operation_guards`
  WHERE `connection_id` = CONNECTION_ID();

  COMMIT;
END$$

DELIMITER ;

CREATE OR REPLACE VIEW `v_active_game_mode_units` AS
SELECT
  `cv`.`game_mode`,
  `rc`.`active_content_version_id` AS `content_version_id`,
  `g`.*
FROM `v_game_units` AS `g`
JOIN `content_versions` AS `cv` ON `cv`.`version_key` = `g`.`content_version`
JOIN `content_release_channels` AS `rc`
  ON `rc`.`active_content_version_id` = `cv`.`id`
 AND `rc`.`channel` = `cv`.`game_mode`
WHERE `cv`.`game_mode` IS NOT NULL
  AND `cv`.`status` = 'published';

CREATE OR REPLACE VIEW `v_active_game_mode_answer_pool` AS
SELECT `g`.*
FROM `v_active_game_mode_units` AS `g`
WHERE `g`.`answer_eligible` = TRUE
  AND `g`.`guessable` = TRUE
  AND `g`.`curation_status` = 'approved';

CREATE OR REPLACE VIEW `v_active_game_mode_unit_aliases` AS
SELECT
  `cv`.`game_mode`,
  `rc`.`active_content_version_id` AS `content_version_id`,
  `a`.`unit_id`,
  `u`.`unit_key`,
  `a`.`locale`,
  `a`.`alias`,
  `a`.`normalized_alias`,
  `a`.`alias_type`
FROM `content_release_channels` AS `rc`
JOIN `content_versions` AS `cv`
  ON `cv`.`id` = `rc`.`active_content_version_id`
 AND `cv`.`game_mode` = `rc`.`channel`
JOIN `units` AS `u` ON `u`.`content_version_id` = `cv`.`id`
JOIN `unit_aliases` AS `a` ON `a`.`unit_id` = `u`.`id`
WHERE `cv`.`game_mode` IS NOT NULL
  AND `cv`.`status` = 'published'
  AND `u`.`guessable` = TRUE
  AND `u`.`curation_status` = 'approved';

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('008', 'Explicit RA2 and Yuri game-mode releases, puzzles, and aggregates')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
