USE `guess_ra2_unit`;

INSERT INTO `content_versions` (
  `version_key`,
  `ruleset_version`,
  `status`,
  `source_hash`,
  `notes`
) VALUES (
  'ra2yr-ocr-inventory-2026-08-12',
  1,
  'draft',
  'afb804f6bdd8dee8657262d65bbf2cfd948dcb7b6d24fca33a63c64fc65f6445',
  'Discovery-only version. The copied Markdown files are XCC file inventories, not importable unit data.'
)
ON DUPLICATE KEY UPDATE
  `source_hash` = VALUES(`source_hash`),
  `notes` = VALUES(`notes`);

SET @content_version_id = (
  SELECT `id`
  FROM `content_versions`
  WHERE `version_key` = 'ra2yr-ocr-inventory-2026-08-12'
);

INSERT INTO `source_files` (
  `content_version_id`,
  `edition`,
  `source_type`,
  `file_name`,
  `relative_path`,
  `sha256`,
  `byte_size`,
  `text_encoding`,
  `import_status`,
  `notes`
) VALUES
  (
    @content_version_id,
    'ra2',
    'inventory-ocr',
    '原版红警单位数据.md',
    '原版红警单位数据.md',
    '795de831b0db3eeb3c081fec064e716700695e6cbed967098ad799566ab7e481',
    6224,
    'utf-8',
    'rejected',
    'XCC inventory OCR only. It lists rules.ini (541915 bytes) but contains no INI unit sections.'
  ),
  (
    @content_version_id,
    'yuris-revenge',
    'inventory-ocr',
    '尤复红警单位数据.md',
    '尤复红警单位数据.md',
    'a3f2724b6475a9589df9d234d7ada5809b4deab4e3d6140920431203c1217098',
    4937,
    'utf-8',
    'rejected',
    'XCC inventory OCR only. It lists rulesmd.ini (743215 bytes) but contains no INI unit sections.'
  )
ON DUPLICATE KEY UPDATE
  `file_name` = VALUES(`file_name`),
  `relative_path` = VALUES(`relative_path`),
  `byte_size` = VALUES(`byte_size`),
  `import_status` = VALUES(`import_status`),
  `notes` = VALUES(`notes`);

