USE `guess_ra2_unit`;

-- This result set must be empty before a content version is validated.
SELECT *
FROM `v_release_quality_issues`
ORDER BY `content_version_id`, `unit_key`, `issue`;

-- Normalized aliases must resolve to only one unit inside a content version.
SELECT
  `u`.`content_version_id`,
  `a`.`locale`,
  `a`.`normalized_alias`,
  COUNT(DISTINCT `a`.`unit_id`) AS `matching_units`
FROM `unit_aliases` AS `a`
JOIN `units` AS `u` ON `u`.`id` = `a`.`unit_id`
GROUP BY `u`.`content_version_id`, `a`.`locale`, `a`.`normalized_alias`
HAVING COUNT(DISTINCT `a`.`unit_id`) > 1;

-- Each content version should expose a non-empty approved answer pool.
SELECT
  `cv`.`version_key`,
  COUNT(`u`.`id`) AS `approved_answers`
FROM `content_versions` AS `cv`
LEFT JOIN `units` AS `u`
  ON `u`.`content_version_id` = `cv`.`id`
 AND `u`.`answer_eligible` = TRUE
 AND `u`.`curation_status` = 'approved'
GROUP BY `cv`.`id`, `cv`.`version_key`
HAVING COUNT(`u`.`id`) = 0;

-- Published content versions must have a reproducible source hash.
SELECT `version_key`, `status`, `source_hash`
FROM `content_versions`
WHERE `status` = 'published'
  AND (`source_hash` IS NULL OR `source_hash` NOT REGEXP '^[0-9a-f]{64}$');

-- Frozen versions must have exactly one immutable classic manifest.
SELECT `cv`.`version_key`, `cv`.`status`, COUNT(`m`.`id`) AS `manifest_count`
FROM `content_versions` AS `cv`
LEFT JOIN `content_release_manifests` AS `m`
  ON `m`.`content_version_id` = `cv`.`id`
 AND `m`.`channel` = 'classic'
WHERE `cv`.`status` IN ('validated', 'published', 'retired')
GROUP BY `cv`.`id`, `cv`.`version_key`, `cv`.`status`
HAVING COUNT(`m`.`id`) <> 1;

-- The channel pointer and status state machine must agree.
SELECT `rc`.`channel`, `rc`.`active_content_version_id`, `cv`.`status`
FROM `content_release_channels` AS `rc`
JOIN `content_versions` AS `cv` ON `cv`.`id` = `rc`.`active_content_version_id`
WHERE `rc`.`active_content_version_id` IS NOT NULL
  AND `cv`.`status` <> 'published';

-- No published version may exist outside the one active classic channel.
SELECT `cv`.`version_key`, `cv`.`status`
FROM `content_versions` AS `cv`
LEFT JOIN `content_release_channels` AS `rc`
  ON `rc`.`active_content_version_id` = `cv`.`id`
 AND `rc`.`channel` = 'classic'
WHERE `cv`.`status` = 'published'
  AND `rc`.`channel` IS NULL;
