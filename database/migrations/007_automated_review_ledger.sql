-- Guess RA2 Unit - immutable automated review ledger and human-only release gate

CREATE TABLE IF NOT EXISTS `automated_review_runs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `content_version_id` BIGINT UNSIGNED NOT NULL,
  `source_file_id` BIGINT UNSIGNED NOT NULL,
  `audit_version` VARCHAR(128) NOT NULL,
  `derivation_rule_prefix` VARCHAR(128) NOT NULL,
  `status` ENUM('completed') NOT NULL,
  `reviewer` VARCHAR(255) NOT NULL,
  `human_signature` BOOLEAN NOT NULL DEFAULT FALSE,
  `counts_for_release_approval` BOOLEAN NOT NULL DEFAULT FALSE,
  `resolved_object_count` INT UNSIGNED NOT NULL,
  `blocked_object_count` INT UNSIGNED NOT NULL,
  `field_pass_count` INT UNSIGNED NOT NULL,
  `human_review_required_count` INT UNSIGNED NOT NULL,
  `report_sha256` CHAR(64) NOT NULL,
  `completed_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_automated_review_run`
    (`source_file_id`, `audit_version`, `derivation_rule_prefix`),
  CONSTRAINT `fk_automated_review_run_source`
    FOREIGN KEY (`source_file_id`, `content_version_id`)
    REFERENCES `source_files` (`id`, `content_version_id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_automated_review_non_human`
    CHECK (`human_signature` = FALSE AND `counts_for_release_approval` = FALSE),
  CONSTRAINT `chk_automated_review_counts`
    CHECK (
      `resolved_object_count` > 0
      AND `field_pass_count` + `human_review_required_count` > 0
    )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS `automated_review_results` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `review_run_id` BIGINT UNSIGNED NOT NULL,
  `candidate_id` BIGINT UNSIGNED NOT NULL,
  `scope` ENUM('object', 'field') NOT NULL,
  `field_name` VARCHAR(64) NULL,
  `result_key` VARCHAR(80)
    GENERATED ALWAYS AS (
      CASE WHEN `scope` = 'object' THEN '__object__' ELSE `field_name` END
    ) STORED,
  `outcome` ENUM('pass', 'human-review-required', 'blocked') NOT NULL,
  `warning_code` VARCHAR(64) NULL,
  `proposed_value_json` JSON NULL,
  `evidence_json` JSON NOT NULL,
  `created_at` TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_automated_review_result`
    (`review_run_id`, `candidate_id`, `result_key`),
  KEY `ix_automated_review_outcome` (`review_run_id`, `outcome`),
  CONSTRAINT `fk_automated_review_result_run`
    FOREIGN KEY (`review_run_id`) REFERENCES `automated_review_runs` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `fk_automated_review_result_candidate`
    FOREIGN KEY (`candidate_id`) REFERENCES `candidate_objects` (`id`)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT `chk_automated_review_result_scope`
    CHECK (
      (`scope` = 'object' AND `field_name` IS NULL)
      OR (`scope` = 'field' AND `field_name` IS NOT NULL)
    ),
  CONSTRAINT `chk_automated_review_result_outcome`
    CHECK (
      (`scope` = 'object' AND `outcome` = 'blocked')
      OR (`scope` = 'field' AND `outcome` IN ('pass', 'human-review-required'))
    )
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
      AND COALESCE(
        JSON_UNQUOTE(JSON_EXTRACT(`cd`.`evidence_json`, '$.humanSignature')),
        'true'
      ) = 'true'
      AND COALESCE(
        JSON_UNQUOTE(JSON_EXTRACT(`cd`.`evidence_json`, '$.countsForReleaseApproval')),
        'true'
      ) = 'true'
  );

DELIMITER $$

CREATE TRIGGER `trg_automated_review_runs_no_update`
BEFORE UPDATE ON `automated_review_runs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'automated_review_runs is immutable';
END$$

CREATE TRIGGER `trg_automated_review_runs_no_delete`
BEFORE DELETE ON `automated_review_runs`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'automated_review_runs is immutable';
END$$

CREATE TRIGGER `trg_automated_review_results_no_update`
BEFORE UPDATE ON `automated_review_results`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'automated_review_results is immutable';
END$$

CREATE TRIGGER `trg_automated_review_results_no_delete`
BEFORE DELETE ON `automated_review_results`
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'automated_review_results is immutable';
END$$

DELIMITER ;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('007', 'Immutable automated review ledger and human-only release gate')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);
