#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

function parseArgs(argv) {
  const options = { input: null, out: null, version: null, ruleset: 1, database: "guess_ra2_unit" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--input") options.input = argv[++index];
    else if (arg === "--out") options.out = argv[++index];
    else if (arg === "--version") options.version = argv[++index];
    else if (arg === "--ruleset") options.ruleset = Number(argv[++index]);
    else if (arg === "--database") options.database = argv[++index];
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.input || !options.out || !options.version || !Number.isInteger(options.ruleset)) {
    throw new Error(
      "Usage: node scripts/content/raw-json-to-sql.mjs " +
        "--input content/staging/raw-rules.json " +
        "--out content/staging/import-raw-rules.sql " +
        "--version ra2yr-raw-1 --ruleset 1",
    );
  }
  if (!/^[A-Za-z0-9_]+$/.test(options.database)) throw new Error("Invalid database identifier");
  return options;
}

function sqlString(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "''")
    .replaceAll("\0", "\\0")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")}'`;
}

function sourceMetadata(fileName) {
  const lower = fileName.toLowerCase();
  const edition = lower.includes("md") ? "yuris-revenge" : "ra2";
  const sourceType = lower.startsWith("art") ? "art" : "rules";
  return { edition, sourceType };
}

function sourceHash(sources) {
  return createHash("sha256")
    .update(
      [...sources]
        .map(({ fileName, sha256 }) => `${fileName}\0${sha256}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

function buildSql(parsed, options) {
  const statements = [
    `USE \`${options.database}\`;`,
    "START TRANSACTION;",
    "",
    "INSERT INTO `content_versions` (`version_key`, `ruleset_version`, `status`, `source_hash`, `notes`)",
    `VALUES (${sqlString(options.version)}, ${options.ruleset}, 'draft', ${sqlString(sourceHash(parsed.sources))}, 'Raw INI import; not approved for gameplay')`,
    "ON DUPLICATE KEY UPDATE",
    "  `id` = LAST_INSERT_ID(`id`),",
    "  `ruleset_version` = VALUES(`ruleset_version`),",
    "  `source_hash` = VALUES(`source_hash`),",
    "  `notes` = VALUES(`notes`);",
    "SET @content_version_id = LAST_INSERT_ID();",
    "",
  ];

  parsed.sources.forEach((source, sourceIndex) => {
    const variable = `@source_${sourceIndex}`;
    const { edition, sourceType } = sourceMetadata(source.fileName);
    statements.push(
      "INSERT INTO `source_files` (",
      "  `content_version_id`, `edition`, `source_type`, `file_name`, `relative_path`,",
      "  `sha256`, `byte_size`, `text_encoding`, `parser_version`, `source_line_count`,",
      "  `diagnostic_count`, `import_status`, `notes`",
      ") VALUES (",
      `  @content_version_id, ${sqlString(edition)}, ${sqlString(sourceType)}, ${sqlString(source.fileName)}, ${sqlString(source.inputPath)},`,
      `  ${sqlString(source.sha256)}, ${source.byteSize}, ${sqlString(source.encoding)}, ${sqlString(parsed.parserVersion)}, ${source.lineCount},`,
      `  ${source.diagnosticCount}, 'parsed', 'Generated from lossless INI parser v2'`,
      ") ON DUPLICATE KEY UPDATE",
      "  `id` = LAST_INSERT_ID(`id`),",
      "  `file_name` = VALUES(`file_name`),",
      "  `relative_path` = VALUES(`relative_path`),",
      "  `byte_size` = VALUES(`byte_size`),",
      "  `text_encoding` = VALUES(`text_encoding`),",
      "  `parser_version` = VALUES(`parser_version`),",
      "  `source_line_count` = VALUES(`source_line_count`),",
      "  `diagnostic_count` = VALUES(`diagnostic_count`),",
      "  `import_status` = 'parsed';",
      `SET ${variable} = LAST_INSERT_ID();`,
      `DELETE FROM \`raw_ini_sections\` WHERE \`source_file_id\` = ${variable};`,
      `DELETE FROM \`raw_ini_lines\` WHERE \`source_file_id\` = ${variable};`,
      `DELETE FROM \`raw_ini_diagnostics\` WHERE \`source_file_id\` = ${variable};`,
      "",
    );

    source.lines.forEach((line) => {
      statements.push(
        "INSERT INTO `raw_ini_lines` (",
        "  `source_file_id`, `source_line`, `line_kind`, `raw_text`, `line_ending`, `section_order`, `property_order`",
        ") VALUES (",
        `  ${variable}, ${line.sourceLine}, ${sqlString(line.kind)}, ${sqlString(line.rawText)}, ${sqlString(line.lineEnding)},`,
        `  ${line.sectionOrder ?? "NULL"}, ${line.propertyOrder ?? "NULL"}`,
        ");",
      );
    });
    statements.push("");

    source.sections.forEach((section) => {
      statements.push(
        "INSERT INTO `raw_ini_sections` (",
        "  `source_file_id`, `section_name`, `section_order`, `source_line`, `raw_header`, `comment_text`",
        ") VALUES (",
        `  ${variable}, ${sqlString(section.name)}, ${section.order}, ${section.sourceLine}, ${sqlString(section.rawHeader)}, ${sqlString(section.commentText)}`,
        ");",
        "SET @section_id = LAST_INSERT_ID();",
      );

      for (const property of section.properties) {
        statements.push(
          "INSERT INTO `raw_ini_properties` (",
          "  `section_id`, `property_name`, `normalized_value`, `raw_value`, `comment_text`,",
          "  `normalization_rule`, `property_order`, `source_line`",
          ") VALUES (",
          `  @section_id, ${sqlString(property.name)}, ${sqlString(property.value)}, ${sqlString(property.rawValue)}, ${sqlString(property.commentText)},`,
          `  ${sqlString(property.normalizationRule)}, ${property.order}, ${property.sourceLine}`,
          ");",
        );
      }
      statements.push("");
    });

    source.diagnostics.forEach((diagnostic, diagnosticIndex) => {
      statements.push(
        "INSERT INTO `raw_ini_diagnostics` (",
        "  `source_file_id`, `diagnostic_order`, `severity`, `diagnostic_code`, `message`,",
        "  `source_line`, `section_name`, `property_name`, `details_json`",
        ") VALUES (",
        `  ${variable}, ${diagnosticIndex}, ${sqlString(diagnostic.severity)}, ${sqlString(diagnostic.code)}, ${sqlString(diagnostic.message)},`,
        `  ${diagnostic.sourceLine ?? "NULL"}, ${sqlString(diagnostic.sectionName)}, ${sqlString(diagnostic.propertyName)}, ${diagnostic.details ? sqlString(JSON.stringify(diagnostic.details)) : "NULL"}`,
        ");",
      );
    });
    statements.push("");
  });

  statements.push("COMMIT;", "");
  return statements.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const parsed = JSON.parse(await readFile(resolve(options.input), "utf8"));
  if (
    parsed.schemaVersion !== 2 ||
    !parsed.parserVersion ||
    !Array.isArray(parsed.sources) ||
    parsed.sources.length === 0
  ) {
    throw new Error("Unsupported or empty parsed INI JSON");
  }
  const sql = buildSql(parsed, options);
  const outputPath = resolve(options.out);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, sql, "utf8");
  process.stdout.write(`Wrote ${outputPath} (${parsed.sources.length} sources)\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
