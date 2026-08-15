-- Run only in an isolated database after migrations 001-008.
-- This fixture proves that RA2 and YR can publish on the same date while the
-- database rejects duplicate, cross-version, cross-mode, and bad-aggregate writes.

USE `guess_ra2_unit`;

SET @mode_hash_ra2 = REPEAT('a', 64);
SET @mode_hash_yr = REPEAT('b', 64);
SET @mode_hash_guard = REPEAT('c', 64);
SET @mode_override_hash = REPEAT('0', 64);

INSERT INTO `content_versions`
  (`version_key`, `ruleset_version`, `game_mode`, `status`, `source_hash`, `notes`)
VALUES
  ('mode-contract-ra2', 1, 'ra2', 'draft', @mode_hash_ra2, 'RA2 mode contract fixture'),
  ('mode-contract-yr', 1, 'yr', 'draft', @mode_hash_yr, 'YR mode contract fixture'),
  ('mode-contract-source-guard', 1, 'ra2', 'draft', @mode_hash_guard, 'negative source fixture');

SET @mode_cv_ra2 = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'mode-contract-ra2');
SET @mode_cv_yr = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'mode-contract-yr');
SET @mode_cv_guard = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'mode-contract-source-guard');

DELIMITER $$

CREATE PROCEDURE `sp_run_game_mode_source_negative_contract`()
BEGIN
  DECLARE `v_failed` BOOLEAN DEFAULT FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `source_files` (
      `content_version_id`, `edition`, `source_type`, `file_name`, `relative_path`,
      `sha256`, `byte_size`, `text_encoding`, `parser_version`, `source_line_count`,
      `diagnostic_count`, `import_status`
    ) VALUES (
      @mode_cv_guard, 'yuris-revenge', 'rules', 'rulesmd.ini', 'fixtures/mode/bad.ini',
      @mode_hash_guard, 1, 'windows-1252', 'westwood-ini-lossless-v2', 1, 0, 'curated'
    );
  END;

  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'contract failed: RA2 content accepted a YR rules source';
  END IF;
END$$

DELIMITER ;

CALL `sp_run_game_mode_source_negative_contract`();
DROP PROCEDURE `sp_run_game_mode_source_negative_contract`;

INSERT INTO `source_files` (
  `content_version_id`, `edition`, `source_type`, `file_name`, `relative_path`,
  `sha256`, `byte_size`, `text_encoding`, `parser_version`, `source_line_count`,
  `diagnostic_count`, `import_status`
) VALUES
  (@mode_cv_ra2, 'ra2', 'rules', 'rules.ini', 'fixtures/mode/ra2/rules.ini',
    @mode_hash_ra2, 100, 'windows-1252', 'westwood-ini-lossless-v2', 10, 0, 'curated'),
  (@mode_cv_yr, 'yuris-revenge', 'rules', 'rulesmd.ini', 'fixtures/mode/yr/rulesmd.ini',
    @mode_hash_yr, 100, 'windows-1252', 'westwood-ini-lossless-v2', 10, 0, 'curated');

SET @mode_sf_ra2 = (SELECT `id` FROM `source_files` WHERE `content_version_id` = @mode_cv_ra2);
SET @mode_sf_yr = (SELECT `id` FROM `source_files` WHERE `content_version_id` = @mode_cv_yr);

INSERT INTO `raw_ini_sections`
  (`source_file_id`, `section_name`, `section_order`, `source_line`, `raw_header`)
VALUES
  (@mode_sf_ra2, 'MRA2', 0, 1, '[MRA2]'),
  (@mode_sf_yr, 'MYR', 0, 1, '[MYR]');

SET @mode_sec_ra2 = (SELECT `id` FROM `raw_ini_sections` WHERE `source_file_id` = @mode_sf_ra2);
SET @mode_sec_yr = (SELECT `id` FROM `raw_ini_sections` WHERE `source_file_id` = @mode_sf_yr);

INSERT INTO `units` (
  `content_version_id`, `unit_key`, `internal_id`, `name_zh_hans`, `name_en`,
  `unit_type`, `transport_capacity`, `turret_type`, `range_value`, `dps_value`,
  `tech_tier`, `footprint`, `control_type`, `cost`, `guessable`,
  `answer_eligible`, `curation_status`
) VALUES
  (@mode_cv_ra2, 'mode-ra2-unit', 'MRA2', '原版契约单位', 'RA2 Contract Unit',
    'vehicle', 0, 'none', 6, 20, 't1', '3x3', 'immune', 800, TRUE, TRUE, 'approved'),
  (@mode_cv_yr, 'mode-yr-unit', 'MYR', '尤复契约单位', 'YR Contract Unit',
    'infantry', 0, 'none', 7, 25, 't2-radar', '<1', 'yuri', 900, TRUE, TRUE, 'approved');

SET @mode_unit_ra2 = (SELECT `id` FROM `units` WHERE `content_version_id` = @mode_cv_ra2);
SET @mode_unit_yr = (SELECT `id` FROM `units` WHERE `content_version_id` = @mode_cv_yr);

INSERT INTO `unit_factions` (`unit_id`, `faction_code`) VALUES
  (@mode_unit_ra2, 'soviets'),
  (@mode_unit_yr, 'yuri');

INSERT INTO `unit_source_refs`
  (`unit_id`, `content_version_id`, `source_file_id`, `section_name`, `locator`, `checked_at`)
VALUES
  (@mode_unit_ra2, @mode_cv_ra2, @mode_sf_ra2, 'MRA2', '[MRA2]', CURRENT_DATE()),
  (@mode_unit_yr, @mode_cv_yr, @mode_sf_yr, 'MYR', '[MYR]', CURRENT_DATE());

INSERT INTO `unit_source_variants` (
  `content_version_id`, `unit_id`, `source_edition`, `source_file_id`,
  `internal_id`, `source_section_id`, `diff_hash`
) VALUES
  (@mode_cv_ra2, @mode_unit_ra2, 'ra2', @mode_sf_ra2, 'MRA2', @mode_sec_ra2, @mode_hash_ra2),
  (@mode_cv_yr, @mode_unit_yr, 'yuris-revenge', @mode_sf_yr, 'MYR', @mode_sec_yr, @mode_hash_yr);

INSERT INTO `unit_field_evidence` (
  `content_version_id`, `unit_id`, `field_name`, `evidence_order`, `source_file_id`,
  `source_section_id`, `property_names_json`, `raw_value_json`, `decided_value_json`,
  `derivation_rule`, `formula_version`, `confidence`, `checked_by`, `checked_at`
)
SELECT
  `fixtures`.`content_version_id`, `fixtures`.`unit_id`, `required`.`field_name`, 0,
  `fixtures`.`source_file_id`, `fixtures`.`source_section_id`, JSON_ARRAY('fixture'),
  JSON_OBJECT('source', 'mode-contract'), JSON_OBJECT('value', 'mode-contract'),
  'mode-contract-fixture', IF(`required`.`field_name` = 'dps', 'dps-v1', NULL),
  'manual', 'mode-contract-test', CURRENT_DATE()
FROM `content_required_fields` AS `required`
CROSS JOIN (
  SELECT @mode_cv_ra2 AS `content_version_id`, @mode_unit_ra2 AS `unit_id`,
         @mode_sf_ra2 AS `source_file_id`, @mode_sec_ra2 AS `source_section_id`
  UNION ALL
  SELECT @mode_cv_yr, @mode_unit_yr, @mode_sf_yr, @mode_sec_yr
) AS `fixtures`
WHERE `required`.`required_for_answer` = TRUE;

CALL `sp_validate_game_mode_content_version`(
  'ra2', @mode_cv_ra2, 'westwood-ini-lossless-v2', 'candidate-converter-v1',
  @mode_override_hash, 'mode-contract-test', 'validate RA2 mode fixture'
);
CALL `sp_activate_game_mode_content_version`(
  'ra2', @mode_cv_ra2, 'mode-contract-test', 'publish RA2 mode fixture'
);

CALL `sp_validate_game_mode_content_version`(
  'yr', @mode_cv_yr, 'westwood-ini-lossless-v2', 'candidate-converter-v1',
  @mode_override_hash, 'mode-contract-test', 'validate YR mode fixture'
);
CALL `sp_activate_game_mode_content_version`(
  'yr', @mode_cv_yr, 'mode-contract-test', 'publish YR mode fixture'
);

INSERT INTO `daily_puzzles` (
  `puzzle_key`, `mode`, `game_mode`, `puzzle_date`, `timezone`, `content_version_id`,
  `ruleset_version`, `answer_unit_id`, `selection_type`
) VALUES
  ('mode-contract-ra2-day', 'classic', 'ra2', '2099-12-31', 'Asia/Shanghai',
    @mode_cv_ra2, 1, @mode_unit_ra2, 'hmac'),
  ('mode-contract-yr-day', 'classic', 'yr', '2099-12-31', 'Asia/Shanghai',
    @mode_cv_yr, 1, @mode_unit_yr, 'hmac');

SET @mode_puzzle_ra2 = (SELECT `id` FROM `daily_puzzles` WHERE `puzzle_key` = 'mode-contract-ra2-day');
SET @mode_puzzle_yr = (SELECT `id` FROM `daily_puzzles` WHERE `puzzle_key` = 'mode-contract-yr-day');

INSERT INTO `daily_aggregates` (`puzzle_id`, `game_mode`)
VALUES (@mode_puzzle_ra2, 'ra2'), (@mode_puzzle_yr, 'yr');

DELIMITER $$

CREATE PROCEDURE `sp_run_game_mode_puzzle_negative_contracts`()
BEGIN
  DECLARE `v_failed` BOOLEAN DEFAULT FALSE;

  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `daily_puzzles` (
      `puzzle_key`, `mode`, `game_mode`, `puzzle_date`, `timezone`, `content_version_id`,
      `ruleset_version`, `answer_unit_id`, `selection_type`
    ) VALUES (
      'mode-contract-ra2-duplicate', 'classic', 'ra2', '2099-12-31', 'Asia/Shanghai',
      @mode_cv_ra2, 1, @mode_unit_ra2, 'hmac'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'contract failed: duplicate date/mode/content puzzle was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `daily_puzzles` (
      `puzzle_key`, `mode`, `game_mode`, `puzzle_date`, `timezone`, `content_version_id`,
      `ruleset_version`, `answer_unit_id`, `selection_type`
    ) VALUES (
      'mode-contract-cross-answer', 'classic', 'ra2', '2099-12-30', 'Asia/Shanghai',
      @mode_cv_ra2, 1, @mode_unit_yr, 'hmac'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'contract failed: cross-mode answer was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `daily_puzzles` (
      `puzzle_key`, `mode`, `game_mode`, `puzzle_date`, `timezone`, `content_version_id`,
      `ruleset_version`, `answer_unit_id`, `selection_type`
    ) VALUES (
      'mode-contract-cross-content', 'classic', 'yr', '2099-12-30', 'Asia/Shanghai',
      @mode_cv_ra2, 1, @mode_unit_ra2, 'hmac'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'contract failed: mismatched puzzle mode/content version was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `daily_aggregates` (`puzzle_id`, `game_mode`) VALUES (@mode_puzzle_ra2, 'yr');
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'contract failed: aggregate with a mismatched puzzle mode was accepted';
  END IF;
END$$

DELIMITER ;

CALL `sp_run_game_mode_puzzle_negative_contracts`();
DROP PROCEDURE `sp_run_game_mode_puzzle_negative_contracts`;

SELECT
  CASE
    WHEN (SELECT COUNT(*) FROM `content_release_channels`
          WHERE `channel` IN ('ra2', 'yr') AND `active_content_version_id` IS NOT NULL) = 2
      AND (SELECT COUNT(*) FROM `v_active_game_mode_answer_pool`
           WHERE `game_mode` IN ('ra2', 'yr')) = 2
      AND (SELECT COUNT(*) FROM `daily_puzzles`
           WHERE `puzzle_date` = '2099-12-31' AND `game_mode` IN ('ra2', 'yr')) = 2
      AND (SELECT COUNT(*) FROM `daily_aggregates` AS `da`
           JOIN `daily_puzzles` AS `dp` ON `dp`.`id` = `da`.`puzzle_id`
           WHERE `dp`.`puzzle_date` = '2099-12-31'
             AND `da`.`game_mode` = `dp`.`game_mode`) = 2
    THEN 'GAME_MODE_CONTRACTS_OK'
    ELSE 'GAME_MODE_CONTRACTS_FAILED'
  END AS `result`;
