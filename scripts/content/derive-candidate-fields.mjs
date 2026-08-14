#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  FIELD_RULE_VERSION,
  createDerivationContext,
  deriveAllFields,
  lowerKeyProperties,
} from "./derive-unit-fields.mjs";

const MOBILE_REGISTRIES = new Map([
  ["InfantryTypes", "infantry"],
  ["VehicleTypes", "vehicle"],
  ["AircraftTypes", "aircraft"],
]);
const GENERATOR_VERSION = "mobile-candidate-fields-v1";

function parseArgs(argv) {
  const options = {
    input: null,
    out: null,
    report: null,
    version: null,
    source: "rulesmd.ini",
    database: "guess_ra2_unit",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--input") options.input = argv[++index];
    else if (arg === "--out") options.out = argv[++index];
    else if (arg === "--report") options.report = argv[++index];
    else if (arg === "--version") options.version = argv[++index];
    else if (arg === "--source") options.source = argv[++index];
    else if (arg === "--database") options.database = argv[++index];
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.input || !options.out || !options.report || !options.version) {
    throw new Error(
      "Usage: node scripts/content/derive-candidate-fields.mjs " +
        "--input content/staging/raw-rules.json --out content/staging/import-mobile-fields.sql " +
        "--report content/staging/yuri-mobile-review.json --version ra2yr-rules-20260812",
    );
  }
  if (!/^[A-Za-z0-9_]+$/.test(options.database)) throw new Error("Invalid database identifier");
  return options;
}

function sqlString(input) {
  if (input === null || input === undefined) return "NULL";
  return `'${String(input)
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "''")
    .replaceAll("\0", "\\0")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")}'`;
}

function jsonSql(input) {
  return input === null || input === undefined ? "NULL" : sqlString(JSON.stringify(input));
}

function singleSection(source, name) {
  const matches = source.sections.filter((section) => section.name === name);
  if (matches.length !== 1) throw new Error(`${source.fileName}: expected one [${name}], found ${matches.length}`);
  return matches[0];
}

function sectionIndexes(source) {
  const exact = new Map();
  const folded = new Map();
  for (const section of source.sections) {
    if (!exact.has(section.name)) exact.set(section.name, []);
    exact.get(section.name).push(section);
    const key = section.name.toLowerCase();
    if (!folded.has(key)) folded.set(key, []);
    folded.get(key).push(section);
  }
  return { exact, folded };
}

function resolveObjectSection(indexes, internalId) {
  const exact = indexes.exact.get(internalId) ?? [];
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const folded = indexes.folded.get(internalId.toLowerCase()) ?? [];
  return folded.length === 1 ? folded[0] : null;
}

function displayMetadata(section) {
  const properties = lowerKeyProperties(section);
  return {
    uiName: properties.values.get("uiname") ?? null,
    sourceName: properties.values.get("name") ?? null,
  };
}

function deriveMobileCandidates(source) {
  const indexes = sectionIndexes(source);
  const records = [];
  const seenInternalIds = new Set();
  for (const [registryName, registryKind] of MOBILE_REGISTRIES) {
    const registry = singleSection(source, registryName);
    const entries = registry.properties
      .filter((property) => /^\d+$/.test(property.name))
      .sort((left, right) => Number(left.name) - Number(right.name));
    for (const entry of entries) {
      const internalId = entry.value.trim();
      const normalizedInternalId = internalId.toUpperCase();
      if (seenInternalIds.has(normalizedInternalId)) {
        records.push({
          internalId,
          registryKind,
          registryOrder: Number(entry.name),
          registrySourceLine: entry.sourceLine,
          sourceSection: null,
          reviewDecision: "blocked-duplicate-registry-alias",
          fields: [],
          manualReviewFields: [],
        });
        continue;
      }
      seenInternalIds.add(normalizedInternalId);
      const section = resolveObjectSection(indexes, internalId);
      if (!section) {
        records.push({
          internalId,
          registryKind,
          registryOrder: Number(entry.name),
          registrySourceLine: entry.sourceLine,
          sourceSection: null,
          reviewDecision: "blocked-missing-or-ambiguous-section",
          fields: [],
          manualReviewFields: [],
        });
        continue;
      }
      const fields = deriveAllFields(createDerivationContext(source, section, registryKind));
      records.push({
        internalId,
        registryKind,
        registryOrder: Number(entry.name),
        registrySourceLine: entry.sourceLine,
        sourceSection: { name: section.name, order: section.order, sourceLine: section.sourceLine },
        ...displayMetadata(section),
        reviewDecision: "engineering-reviewed-needs-ra2-fact-review",
        fields,
        manualReviewFields: fields.filter((field) => field.confidence === "manual-required").map((field) => field.fieldName),
      });
    }
  }
  return records;
}

function fieldSql(record, field) {
  return [
    "SELECT `id` INTO @candidate_id FROM `candidate_objects`",
    `WHERE \`source_file_id\` = @source_file_id AND \`registry_kind\` = ${sqlString(record.registryKind)}`,
    `  AND \`registry_order\` = ${record.registryOrder} LIMIT 1;`,
    "INSERT INTO `candidate_field_values`",
    "  (`candidate_id`, `field_name`, `raw_value_json`, `proposed_value_json`, `derivation_rule`, `confidence`, `warning_code`, `evidence_json`)",
    `VALUES (@candidate_id, ${sqlString(field.fieldName)}, ${jsonSql(field.rawValue)}, ${jsonSql(field.proposedValue)},`,
    `  ${sqlString(field.derivationRule)}, ${sqlString(field.confidence)}, ${sqlString(field.warningCode)}, ${jsonSql(field.evidence)})`,
    "ON DUPLICATE KEY UPDATE",
    "  `raw_value_json` = VALUES(`raw_value_json`),",
    "  `proposed_value_json` = VALUES(`proposed_value_json`),",
    "  `confidence` = VALUES(`confidence`),",
    "  `warning_code` = VALUES(`warning_code`),",
    "  `evidence_json` = VALUES(`evidence_json`);",
  ].join("\n");
}

function generateSql(options, source, records) {
  const statements = [
    "-- Generated candidate fields. Review report remains authoritative for machine-review scope.",
    `USE \`${options.database}\`;`,
    "START TRANSACTION;",
    "SET @content_version_id = NULL;",
    `SELECT \`id\` INTO @content_version_id FROM \`content_versions\` WHERE \`version_key\` = ${sqlString(options.version)} LIMIT 1;`,
    "SET @source_file_id = NULL;",
    `SELECT \`id\` INTO @source_file_id FROM \`source_files\` WHERE \`content_version_id\` = @content_version_id AND \`file_name\` = ${sqlString(source.fileName)} LIMIT 1;`,
    "SET @candidate_id = NULL;",
  ];
  for (const record of records.filter((item) => item.fields.length > 0)) {
    for (const field of record.fields) statements.push(fieldSql(record, field));
  }
  statements.push(
    "UPDATE `candidate_objects`",
    "SET `status` = 'review'",
    "WHERE `source_file_id` = @source_file_id",
    "  AND `registry_kind` IN ('infantry', 'vehicle', 'aircraft')",
    "  AND `status` = 'normalized';",
    "COMMIT;",
    "",
  );
  return statements.join("\n\n");
}

const options = parseArgs(process.argv.slice(2));
const parsed = JSON.parse(await readFile(resolve(options.input), "utf8"));
const sources = parsed.sources.filter((source) => source.fileName.toLowerCase() === options.source.toLowerCase());
if (sources.length !== 1) throw new Error(`Expected one source named ${options.source}, found ${sources.length}`);
const source = sources[0];
const records = deriveMobileCandidates(source);
const report = {
  schemaVersion: 1,
  generatorVersion: GENERATOR_VERSION,
  derivationRuleVersion: FIELD_RULE_VERSION,
  generatedAt: new Date().toISOString(),
  contentVersion: options.version,
  sourceFile: { fileName: source.fileName, sha256: source.sha256 },
  review: {
    reviewer: "codex-engineering-review-v1",
    scope: "Yuri's Revenge registered mobile objects",
    assertion: "Engineering consistency review only; RA2 factual reviewer approval is still required.",
  },
  summary: {
    registeredMobileObjects: records.length,
    resolvedObjects: records.filter((record) => record.fields.length > 0).length,
    blockedObjects: records.filter((record) => record.fields.length === 0).length,
    derivedFieldRows: records.reduce((total, record) => total + record.fields.length, 0),
    manualReviewFieldRows: records.reduce(
      (total, record) => total + record.fields.filter((field) => field.confidence === "manual-required").length,
      0,
    ),
  },
  objects: records,
};
await mkdir(dirname(resolve(options.out)), { recursive: true });
await mkdir(dirname(resolve(options.report)), { recursive: true });
await writeFile(resolve(options.out), generateSql(options, source, records), "utf8");
await writeFile(resolve(options.report), `${JSON.stringify(report, null, 2)}\n`, "utf8");
process.stdout.write(`${JSON.stringify(report.summary)}\n`);
