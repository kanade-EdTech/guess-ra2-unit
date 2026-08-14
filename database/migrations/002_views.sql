USE `guess_ra2_unit`;

CREATE OR REPLACE VIEW `v_game_units` AS
SELECT
  `u`.`id`,
  `cv`.`version_key` AS `content_version`,
  `cv`.`ruleset_version`,
  `u`.`unit_key`,
  `u`.`internal_id`,
  `u`.`name_zh_hans`,
  `u`.`name_en`,
  `u`.`unit_type`,
  `u`.`transport_capacity`,
  `u`.`turret_type`,
  `u`.`range_value`,
  `u`.`dps_value`,
  `u`.`tech_tier`,
  `u`.`footprint`,
  `u`.`control_type`,
  `u`.`cost`,
  `u`.`guessable`,
  `u`.`answer_eligible`,
  `u`.`curation_status`,
  (
    SELECT JSON_ARRAYAGG(`uf`.`faction_code`)
    FROM `unit_factions` AS `uf`
    WHERE `uf`.`unit_id` = `u`.`id`
  ) AS `factions`,
  (
    SELECT JSON_OBJECTAGG(
      `uw`.`weapon_slot`,
      JSON_OBJECT(
        'internalId', `uw`.`internal_id`,
        'nameZhHans', `uw`.`name_zh_hans`,
        'nameEn', `uw`.`name_en`,
        'range', `uw`.`range_value`,
        'dps', `uw`.`dps_value`
      )
    )
    FROM `unit_weapons` AS `uw`
    WHERE `uw`.`unit_id` = `u`.`id`
  ) AS `weapons`
FROM `units` AS `u`
JOIN `content_versions` AS `cv`
  ON `cv`.`id` = `u`.`content_version_id`;

CREATE OR REPLACE VIEW `v_content_quality_issues` AS
SELECT `u`.`id` AS `unit_id`, `u`.`unit_key`, 'missing_faction' AS `issue`
FROM `units` AS `u`
LEFT JOIN `unit_factions` AS `uf` ON `uf`.`unit_id` = `u`.`id`
WHERE `uf`.`unit_id` IS NULL

UNION ALL

SELECT `u`.`id`, `u`.`unit_key`, 'unsupported_faction_combination'
FROM `units` AS `u`
JOIN `unit_factions` AS `uf` ON `uf`.`unit_id` = `u`.`id`
GROUP BY `u`.`id`, `u`.`unit_key`
HAVING NOT (
  COUNT(*) = 1
  OR (
    COUNT(*) = 2
    AND SUM(`uf`.`faction_code` = 'allies') = 1
    AND SUM(`uf`.`faction_code` = 'soviets') = 1
  )
  OR (
    COUNT(*) = 2
    AND SUM(`uf`.`faction_code` = 'soviets') = 1
    AND SUM(`uf`.`faction_code` = 'yuri') = 1
  )
)

UNION ALL

SELECT `u`.`id`, `u`.`unit_key`, 'answer_not_approved'
FROM `units` AS `u`
WHERE `u`.`answer_eligible` = TRUE
  AND (`u`.`guessable` = FALSE OR `u`.`curation_status` <> 'approved')

UNION ALL

SELECT `u`.`id`, `u`.`unit_key`, 'deployed_weapon_without_primary'
FROM `units` AS `u`
JOIN `unit_weapons` AS `deployed`
  ON `deployed`.`unit_id` = `u`.`id`
 AND `deployed`.`weapon_slot` = 'deployed'
LEFT JOIN `unit_weapons` AS `primary_weapon`
  ON `primary_weapon`.`unit_id` = `u`.`id`
 AND `primary_weapon`.`weapon_slot` = 'primary'
WHERE `primary_weapon`.`id` IS NULL;

INSERT INTO `schema_migrations` (`version`, `description`)
VALUES ('002', 'Runtime unit and content quality views')
ON DUPLICATE KEY UPDATE `description` = VALUES(`description`);

