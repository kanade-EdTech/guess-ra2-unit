-- Run as a MySQL administrator after migrations 001-008.
-- This creates roles only. Create users and passwords interactively or via a secret manager.

CREATE ROLE IF NOT EXISTS
  'guess_ra2_migrator_role',
  'guess_ra2_importer_role',
  'guess_ra2_releaser_role',
  'guess_ra2_app_role';

-- Project-scoped schema changes; deliberately no global privileges or GRANT OPTION.
GRANT ALL PRIVILEGES ON `guess_ra2_unit`.* TO 'guess_ra2_migrator_role';

-- Draft content construction. Status changes remain blocked by database triggers.
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`content_versions` TO 'guess_ra2_importer_role';
GRANT SELECT ON `guess_ra2_unit`.`game_modes` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`source_files` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`raw_ini_sections` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`raw_ini_properties` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`raw_ini_lines` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`raw_ini_diagnostics` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`candidate_objects` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`candidate_field_values` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT ON `guess_ra2_unit`.`curation_decisions` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`units` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_factions` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_aliases` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_weapons` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_source_refs` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_source_variants` TO 'guess_ra2_importer_role';
GRANT SELECT, INSERT, UPDATE, DELETE ON `guess_ra2_unit`.`unit_field_evidence` TO 'guess_ra2_importer_role';
GRANT SELECT ON `guess_ra2_unit`.`content_required_fields` TO 'guess_ra2_importer_role';
GRANT SELECT ON `guess_ra2_unit`.`v_content_quality_issues` TO 'guess_ra2_importer_role';
GRANT SELECT ON `guess_ra2_unit`.`v_release_quality_issues` TO 'guess_ra2_importer_role';

-- Release authority is limited to reviewed views and controlled procedures.
GRANT SELECT ON `guess_ra2_unit`.`content_versions` TO 'guess_ra2_releaser_role';
GRANT SELECT ON `guess_ra2_unit`.`content_release_manifests` TO 'guess_ra2_releaser_role';
GRANT SELECT ON `guess_ra2_unit`.`content_release_channels` TO 'guess_ra2_releaser_role';
GRANT SELECT ON `guess_ra2_unit`.`content_version_transitions` TO 'guess_ra2_releaser_role';
GRANT SELECT ON `guess_ra2_unit`.`game_modes` TO 'guess_ra2_releaser_role';
GRANT SELECT ON `guess_ra2_unit`.`v_release_quality_issues` TO 'guess_ra2_releaser_role';
GRANT EXECUTE ON PROCEDURE `guess_ra2_unit`.`sp_validate_content_version` TO 'guess_ra2_releaser_role';
GRANT EXECUTE ON PROCEDURE `guess_ra2_unit`.`sp_activate_content_version` TO 'guess_ra2_releaser_role';
GRANT EXECUTE ON PROCEDURE `guess_ra2_unit`.`sp_validate_game_mode_content_version` TO 'guess_ra2_releaser_role';
GRANT EXECUTE ON PROCEDURE `guess_ra2_unit`.`sp_activate_game_mode_content_version` TO 'guess_ra2_releaser_role';

-- Runtime only receives mode-keyed active views; classic views are legacy-only.
GRANT SELECT ON `guess_ra2_unit`.`game_modes` TO 'guess_ra2_app_role';
GRANT SELECT ON `guess_ra2_unit`.`v_active_game_mode_units` TO 'guess_ra2_app_role';
GRANT SELECT ON `guess_ra2_unit`.`v_active_game_mode_answer_pool` TO 'guess_ra2_app_role';
GRANT SELECT ON `guess_ra2_unit`.`v_active_game_mode_unit_aliases` TO 'guess_ra2_app_role';
GRANT SELECT, INSERT ON `guess_ra2_unit`.`daily_puzzles` TO 'guess_ra2_app_role';
GRANT SELECT, INSERT, UPDATE ON `guess_ra2_unit`.`daily_aggregates` TO 'guess_ra2_app_role';

-- Example account binding (execute separately; never commit real passwords):
-- CREATE USER 'guess_ra2_app'@'127.0.0.1' IDENTIFIED BY '<from-secret-manager>';
-- GRANT 'guess_ra2_app_role' TO 'guess_ra2_app'@'127.0.0.1';
-- SET DEFAULT ROLE 'guess_ra2_app_role' TO 'guess_ra2_app'@'127.0.0.1';
