SET @hash_a = REPEAT('a', 64);
SET @hash_b = REPEAT('b', 64);
SET @hash_c = REPEAT('c', 64);
SET @zero_hash = REPEAT('0', 64);

INSERT INTO `content_versions`
  (`version_key`, `ruleset_version`, `status`, `source_hash`, `notes`)
VALUES
  ('contract-v1', 1, 'draft', @hash_a, 'release contract fixture'),
  ('contract-v2', 1, 'draft', @hash_b, 'release contract fixture'),
  ('contract-bad', 1, 'draft', @hash_c, 'negative release fixture');

SET @v1 = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'contract-v1');
SET @v2 = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'contract-v2');
SET @v_bad = (SELECT `id` FROM `content_versions` WHERE `version_key` = 'contract-bad');

INSERT INTO `source_files` (
  `content_version_id`, `edition`, `source_type`, `file_name`, `relative_path`,
  `sha256`, `byte_size`, `text_encoding`, `parser_version`, `source_line_count`,
  `diagnostic_count`, `import_status`
) VALUES
  (@v1, 'yuris-revenge', 'rules', 'rulesmd.ini', 'fixtures/v1/rulesmd.ini', @hash_a,
    100, 'windows-1252', 'westwood-ini-lossless-v2', 10, 0, 'curated'),
  (@v2, 'yuris-revenge', 'rules', 'rulesmd.ini', 'fixtures/v2/rulesmd.ini', @hash_b,
    100, 'windows-1252', 'westwood-ini-lossless-v2', 10, 0, 'curated'),
  (@v_bad, 'yuris-revenge', 'rules', 'rulesmd.ini', 'fixtures/bad/rulesmd.ini', @hash_c,
    100, 'windows-1252', 'westwood-ini-lossless-v2', 10, 0, 'curated');

SET @s1 = (SELECT `id` FROM `source_files` WHERE `content_version_id` = @v1 LIMIT 1);
SET @s2 = (SELECT `id` FROM `source_files` WHERE `content_version_id` = @v2 LIMIT 1);
SET @s_bad = (SELECT `id` FROM `source_files` WHERE `content_version_id` = @v_bad LIMIT 1);

INSERT INTO `raw_ini_sections`
  (`source_file_id`, `section_name`, `section_order`, `source_line`, `raw_header`)
VALUES
  (@s1, 'FV1', 0, 1, '[FV1]'),
  (@s2, 'FV2', 0, 1, '[FV2]'),
  (@s_bad, 'FBAD', 0, 1, '[FBAD]');

SET @sec1 = (SELECT `id` FROM `raw_ini_sections` WHERE `source_file_id` = @s1 LIMIT 1);
SET @sec2 = (SELECT `id` FROM `raw_ini_sections` WHERE `source_file_id` = @s2 LIMIT 1);
SET @sec_bad = (SELECT `id` FROM `raw_ini_sections` WHERE `source_file_id` = @s_bad LIMIT 1);

INSERT INTO `units` (
  `content_version_id`, `unit_key`, `internal_id`, `name_zh_hans`, `name_en`,
  `unit_type`, `transport_capacity`, `turret_type`, `range_value`, `dps_value`,
  `tech_tier`, `footprint`, `control_type`, `cost`, `guessable`,
  `answer_eligible`, `curation_status`
) VALUES
  (@v1, 'fixture-v1', 'FV1', '测试单位一', 'Fixture One', 'vehicle', 12, 'free', 6, 20,
    't2-radar', '3x3', 'yuri', 900, TRUE, TRUE, 'approved'),
  (@v2, 'fixture-v2', 'FV2', '测试单位二', 'Fixture Two', 'vehicle', 5, 'stationary-only', 8, 25,
    't3-lab', '3x4', 'yuri-prime', 1200, TRUE, TRUE, 'approved'),
  (@v_bad, 'fixture-bad', 'FBAD', '坏数据单位', 'Bad Fixture', 'vehicle', 0, 'none', NULL, NULL,
    'none-capture', '<1', 'immune', NULL, TRUE, TRUE, 'approved');

SET @u1 = (SELECT `id` FROM `units` WHERE `content_version_id` = @v1 LIMIT 1);
SET @u2 = (SELECT `id` FROM `units` WHERE `content_version_id` = @v2 LIMIT 1);
SET @u_bad = (SELECT `id` FROM `units` WHERE `content_version_id` = @v_bad LIMIT 1);

INSERT INTO `unit_factions` (`unit_id`, `faction_code`) VALUES
  (@u1, 'soviets'), (@u1, 'yuri'),
  (@u2, 'allies'), (@u2, 'soviets'),
  (@u_bad, 'allies'), (@u_bad, 'yuri');

INSERT INTO `unit_source_variants` (
  `content_version_id`, `unit_id`, `source_edition`, `source_file_id`,
  `internal_id`, `source_section_id`, `diff_hash`
) VALUES
  (@v1, @u1, 'yuris-revenge', @s1, 'FV1', @sec1, @hash_a),
  (@v2, @u2, 'yuris-revenge', @s2, 'FV2', @sec2, @hash_b),
  (@v_bad, @u_bad, 'yuris-revenge', @s_bad, 'FBAD', @sec_bad, @hash_c);

INSERT INTO `unit_field_evidence` (
  `content_version_id`, `unit_id`, `field_name`, `evidence_order`, `source_file_id`,
  `source_section_id`, `property_names_json`, `raw_value_json`, `decided_value_json`,
  `derivation_rule`, `formula_version`, `confidence`, `checked_by`, `checked_at`
)
SELECT
  `fixtures`.`content_version_id`, `fixtures`.`unit_id`, `rf`.`field_name`, 0,
  `fixtures`.`source_file_id`, `fixtures`.`source_section_id`, JSON_ARRAY('fixture'),
  JSON_OBJECT('source', 'fixture'), JSON_OBJECT('value', 'fixture'),
  'contract-fixture', IF(`rf`.`field_name` = 'dps', 'dps-v1', NULL),
  'manual', 'contract-test', CURRENT_DATE()
FROM `content_required_fields` AS `rf`
CROSS JOIN (
  SELECT @v1 AS `content_version_id`, @u1 AS `unit_id`, @s1 AS `source_file_id`, @sec1 AS `source_section_id`
  UNION ALL
  SELECT @v2, @u2, @s2, @sec2
) AS `fixtures`
WHERE `rf`.`required_for_answer` = TRUE;

INSERT INTO `candidate_objects` (
  `content_version_id`, `source_file_id`, `registry_kind`, `registry_order`,
  `raw_internal_id`, `normalized_internal_id`, `resolved_section_id`, `status`,
  `promoted_unit_id`
) VALUES (
  @v1, @s1, 'vehicle', 0, 'FV1', 'FV1', @sec1, 'promoted', @u1
);

SET @candidate_v1 = (
  SELECT `id` FROM `candidate_objects`
  WHERE `source_file_id` = @s1 AND `registry_kind` = 'vehicle' AND `registry_order` = 0
);

INSERT INTO `candidate_field_values` (
  `candidate_id`, `field_name`, `raw_value_json`, `proposed_value_json`,
  `derivation_rule`, `confidence`, `warning_code`, `evidence_json`
) VALUES (
  @candidate_v1, 'controlType', JSON_OBJECT('fixture', TRUE), JSON_QUOTE('yuri'),
  'contract-manual-field-v1', 'manual-required', 'CONTROL_MECHANICS_REQUIRE_REVIEW',
  JSON_OBJECT('source', 'contract')
);

INSERT INTO `curation_decisions` (
  `candidate_id`, `field_name`, `previous_value_json`, `decided_value_json`,
  `decision`, `rationale`, `evidence_json`, `reviewer`
) VALUES (
  @candidate_v1, 'controlType', JSON_QUOTE('yuri'), JSON_QUOTE('yuri'),
  'approve', 'AI approval must not satisfy the human release gate',
  JSON_OBJECT('humanSignature', FALSE, 'countsForReleaseApproval', FALSE),
  'contract-ai-reviewer'
);

SET @ai_only_issue_count = (
  SELECT COUNT(*) FROM `v_release_quality_issues`
  WHERE `content_version_id` = @v1
    AND `unit_id` = @u1
    AND `issue` = 'unresolved_candidate_field:controlType'
);

INSERT INTO `curation_decisions` (
  `candidate_id`, `field_name`, `previous_value_json`, `decided_value_json`,
  `decision`, `rationale`, `evidence_json`, `reviewer`
) VALUES (
  @candidate_v1, 'controlType', JSON_QUOTE('yuri'), JSON_QUOTE('yuri'),
  'approve', 'Human fixture approval satisfies the release gate',
  JSON_OBJECT('humanSignature', TRUE, 'countsForReleaseApproval', TRUE),
  'contract-human-reviewer'
);

SET @human_issue_count = (
  SELECT COUNT(*) FROM `v_release_quality_issues`
  WHERE `content_version_id` = @v1
    AND `unit_id` = @u1
    AND `issue` = 'unresolved_candidate_field:controlType'
);

CALL `sp_validate_content_version`(
  @v1, 'westwood-ini-lossless-v2', 'candidate-converter-v1', @zero_hash,
  'contract-test', 'validate first fixture release'
);
CALL `sp_activate_content_version`(@v1, 'contract-test', 'publish first fixture release');

CALL `sp_validate_content_version`(
  @v2, 'westwood-ini-lossless-v2', 'candidate-converter-v1', @zero_hash,
  'contract-test', 'validate second fixture release'
);
CALL `sp_activate_content_version`(@v2, 'contract-test', 'publish second fixture release');
CALL `sp_activate_content_version`(@v1, 'contract-test', 'rollback to first fixture release');

INSERT INTO `daily_puzzles` (
  `puzzle_key`, `mode`, `puzzle_date`, `timezone`, `content_version_id`,
  `ruleset_version`, `answer_unit_id`, `selection_type`
) VALUES (
  'contract-active-answer', 'classic', '2098-12-31', 'Asia/Shanghai',
  @v1, 1, @u1, 'hmac'
);

DELIMITER $$

CREATE PROCEDURE `sp_run_release_negative_contracts`()
BEGIN
  DECLARE `v_failed` BOOLEAN DEFAULT FALSE;

  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `units` (
      `content_version_id`, `unit_key`, `internal_id`, `name_zh_hans`, `unit_type`,
      `transport_capacity`, `turret_type`, `tech_tier`, `footprint`, `control_type`
    ) VALUES (
      @v_bad, 'invalid-transport', 'ITRANS', '非法运载量', 'vehicle',
      2, 'none', 't1', '1x1', 'immune'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: transport capacity 2 was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    UPDATE `units` SET `cost` = 1 WHERE `id` = @u1;
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: frozen unit update was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    UPDATE `content_versions` SET `status` = 'retired' WHERE `id` = @v1;
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: direct status update was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    UPDATE `content_release_manifests` SET `answer_count` = 999
    WHERE `content_version_id` = @v1;
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: manifest update was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `daily_puzzles` (
      `puzzle_key`, `mode`, `puzzle_date`, `timezone`, `content_version_id`,
      `ruleset_version`, `answer_unit_id`, `selection_type`
    ) VALUES (
      'contract-cross-version', 'classic', '2099-01-01', 'Asia/Shanghai',
      @v2, 1, @u1, 'hmac'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: cross-version answer was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    INSERT INTO `unit_source_variants` (
      `content_version_id`, `unit_id`, `source_edition`, `source_file_id`, `internal_id`
    ) VALUES (@v_bad, @u_bad, 'yuris-revenge', @s1, 'CROSS_VERSION');
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: cross-version source evidence was accepted';
  END IF;

  SET `v_failed` = FALSE;
  BEGIN
    DECLARE CONTINUE HANDLER FOR SQLEXCEPTION SET `v_failed` = TRUE;
    CALL `sp_validate_content_version`(
      @v_bad, 'westwood-ini-lossless-v2', 'candidate-converter-v1', @zero_hash,
      'contract-test', 'this must fail on faction and evidence gates'
    );
  END;
  IF NOT `v_failed` THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'contract failed: invalid release was validated';
  END IF;
END$$

DELIMITER ;

CALL `sp_run_release_negative_contracts`();
DROP PROCEDURE `sp_run_release_negative_contracts`;

SELECT
  CASE
    WHEN (SELECT COUNT(*) FROM `content_release_channels` WHERE `channel` = 'classic') = 1
      AND (SELECT `active_content_version_id` FROM `content_release_channels` WHERE `channel` = 'classic') = @v1
      AND (SELECT `status` FROM `content_versions` WHERE `id` = @v1) = 'published'
      AND (SELECT `status` FROM `content_versions` WHERE `id` = @v2) = 'retired'
      AND (SELECT COUNT(*) FROM `content_release_manifests` WHERE `content_version_id` IN (@v1, @v2)) = 2
      AND (SELECT COUNT(*) FROM `content_version_transitions` WHERE `content_version_id` IN (@v1, @v2)) = 7
      AND (SELECT COUNT(*) FROM `v_active_answer_pool`) = 1
      AND @ai_only_issue_count = 1
      AND @human_issue_count = 0
    THEN 'RELEASE_MODEL_CONTRACTS_OK'
    ELSE 'RELEASE_MODEL_CONTRACTS_FAILED'
  END AS `result`;
