#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const REVIEWER = "Codex AI工程复核";
const EXPECTED_FIELDS = [
  "factions",
  "unitType",
  "transportCapacity",
  "turretType",
  "weapons",
  "range",
  "dps",
  "techTier",
  "footprint",
  "controlType",
  "cost",
];
const ALLOWED = {
  unitType: new Set(["infantry", "naval", "aircraft-only", "vehicle"]),
  transportCapacity: new Set([0, 1, 5, 10, 12]),
  turretType: new Set(["none", "free", "stationary-only"]),
  techTier: new Set(["t1", "t2-radar", "t3-lab", "t4-spy", "none-capture", null]),
  footprint: new Set(["<1"]),
  controlType: new Set(["immune", "yuri", "yuri-prime", "instant-ground"]),
};
const ALLOWED_FACTIONS = new Set([
  "allies",
  "soviets",
  "yuri",
  "neutral",
  "allies,soviets",
  "soviets,yuri",
]);

function parseArgs(argv) {
  const options = { input: null, out: null, report: null, database: "guess_ra2_unit" };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--input") options.input = argv[++index];
    else if (arg === "--out") options.out = argv[++index];
    else if (arg === "--report") options.report = argv[++index];
    else if (arg === "--database") options.database = argv[++index];
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!options.input || !options.out || !options.report) {
    throw new Error(
      "Usage: node scripts/content/generate-ai-mobile-review.mjs " +
        "--input content/staging/yuri-mobile-review-v2.json " +
        "--out content/staging/import-ai-mobile-review-v2.sql " +
        "--report content/staging/yuri-mobile-ai-audit-v2.json",
    );
  }
  if (!/^[A-Za-z0-9_]+$/.test(options.database)) throw new Error("Invalid database identifier");
  return options;
}

function isNonNegativeNumber(value) {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function validateField(field) {
  if (!field.derivationRule.startsWith("ra2yr-field-derivation-v2:")) return "unexpected derivation rule";
  if (field.confidence === "manual-required" && !field.warningCode) return "manual field lacks warning code";
  if (!field.evidence?.sourceFile || !field.evidence?.sectionName) return "source evidence is incomplete";
  const value = field.proposedValue;
  if (field.fieldName === "factions") {
    if (value === null) return null;
    if (!Array.isArray(value) || !ALLOWED_FACTIONS.has(value.join(","))) return "unsupported faction set";
  } else if (ALLOWED[field.fieldName] && !ALLOWED[field.fieldName].has(value)) {
    return `unsupported ${field.fieldName}`;
  } else if (["range", "dps", "cost"].includes(field.fieldName) && !isNonNegativeNumber(value)) {
    return `${field.fieldName} must be non-negative or null`;
  } else if (field.fieldName === "weapons") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "weapons must be an object";
    if (![value.primary, value.deployed].every((item) => item === null || typeof item === "string")) {
      return "weapon roles must be strings or null";
    }
  }
  return null;
}

function validateReview(review) {
  const anomalies = [];
  const warningCounts = {};
  let manualFieldRows = 0;
  let resolvedObjects = 0;
  let blockedObjects = 0;
  for (const object of review.objects) {
    if (object.fields.length === 0) {
      blockedObjects += 1;
      continue;
    }
    resolvedObjects += 1;
    const names = object.fields.map(({ fieldName }) => fieldName);
    if (names.length !== EXPECTED_FIELDS.length || new Set(names).size !== EXPECTED_FIELDS.length) {
      anomalies.push({ internalId: object.internalId, issue: "field count or uniqueness mismatch" });
    }
    for (const expected of EXPECTED_FIELDS) {
      if (!names.includes(expected)) anomalies.push({ internalId: object.internalId, fieldName: expected, issue: "missing field" });
    }
    for (const field of object.fields) {
      const issue = validateField(field);
      if (issue) anomalies.push({ internalId: object.internalId, fieldName: field.fieldName, issue });
      if (field.confidence === "manual-required") {
        manualFieldRows += 1;
        warningCounts[field.warningCode] = (warningCounts[field.warningCode] ?? 0) + 1;
      }
    }
  }
  return { resolvedObjects, blockedObjects, manualFieldRows, warningCounts, anomalies };
}

function sqlString(value) {
  return `'${String(value).replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;
}

function generateSql(options, review) {
  const database = `\`${options.database}\``;
  const version = sqlString(review.contentVersion);
  const sourceFile = sqlString(review.sourceFile.fileName);
  const reviewer = sqlString(REVIEWER);
  return `-- Generated AI engineering review. These rows never count as human release approval.
USE ${database};
START TRANSACTION;

INSERT INTO \`curation_decisions\`
  (\`candidate_id\`, \`field_name\`, \`previous_value_json\`, \`decided_value_json\`,
   \`decision\`, \`rationale\`, \`evidence_json\`, \`reviewer\`)
SELECT
  co.id,
  cfv.field_name,
  cfv.proposed_value_json,
  cfv.proposed_value_json,
  'needs-review',
  CONCAT(
    'AI工程复核：v2字段结构、来源证据和产品枚举校验通过；警告 ',
    cfv.warning_code,
    ' 仍须人类红警资料审核者裁定。'
  ),
  JSON_OBJECT(
    'reviewMethod', 'Codex AI engineering evidence review',
    'humanSignature', FALSE,
    'countsForReleaseApproval', FALSE,
    'sourceFile', sf.file_name,
    'sourceHash', sf.sha256,
    'derivationRule', cfv.derivation_rule,
    'warningCode', cfv.warning_code,
    'contentVersion', cv.version_key
  ),
  ${reviewer}
FROM \`candidate_objects\` co
JOIN \`source_files\` sf ON sf.id = co.source_file_id
JOIN \`content_versions\` cv ON cv.id = co.content_version_id
JOIN \`candidate_field_values\` cfv ON cfv.candidate_id = co.id
WHERE cv.version_key = ${version}
  AND sf.file_name = ${sourceFile}
  AND co.registry_kind IN ('infantry', 'vehicle', 'aircraft')
  AND cfv.derivation_rule LIKE 'ra2yr-field-derivation-v2:%'
  AND cfv.confidence = 'manual-required'
  AND NOT EXISTS (
    SELECT 1
    FROM \`curation_decisions\` human_decision
    WHERE human_decision.candidate_id = co.id
      AND human_decision.field_name = cfv.field_name
      AND human_decision.decision IN ('approve', 'override')
  )
  AND NOT EXISTS (
    SELECT 1
    FROM \`curation_decisions\` prior_ai
    WHERE prior_ai.candidate_id = co.id
      AND prior_ai.field_name = cfv.field_name
      AND prior_ai.reviewer = ${reviewer}
      AND JSON_UNQUOTE(JSON_EXTRACT(prior_ai.evidence_json, '$.derivationRule')) = cfv.derivation_rule
  );

SET @field_review_rows = ROW_COUNT();

INSERT INTO \`curation_decisions\`
  (\`candidate_id\`, \`field_name\`, \`previous_value_json\`, \`decided_value_json\`,
   \`decision\`, \`rationale\`, \`evidence_json\`, \`reviewer\`)
SELECT
  co.id,
  NULL,
  NULL,
  NULL,
  'needs-review',
  'AI工程复核阻断：注册表对象没有唯一可解析的源配置节，不能生成十一项字段。',
  JSON_OBJECT(
    'reviewMethod', 'Codex AI engineering evidence review',
    'humanSignature', FALSE,
    'countsForReleaseApproval', FALSE,
    'sourceFile', sf.file_name,
    'sourceHash', sf.sha256,
    'resolutionStatus', co.status,
    'warningCode', 'MISSING_REGISTERED_SECTION',
    'contentVersion', cv.version_key,
    'auditRule', 'ra2yr-object-resolution-ai-review-v1'
  ),
  ${reviewer}
FROM \`candidate_objects\` co
JOIN \`source_files\` sf ON sf.id = co.source_file_id
JOIN \`content_versions\` cv ON cv.id = co.content_version_id
WHERE cv.version_key = ${version}
  AND sf.file_name = ${sourceFile}
  AND co.registry_kind IN ('infantry', 'vehicle', 'aircraft')
  AND co.status = 'missing'
  AND NOT EXISTS (
    SELECT 1
    FROM \`curation_decisions\` prior_ai
    WHERE prior_ai.candidate_id = co.id
      AND prior_ai.field_name IS NULL
      AND prior_ai.reviewer = ${reviewer}
      AND JSON_UNQUOTE(JSON_EXTRACT(prior_ai.evidence_json, '$.auditRule')) = 'ra2yr-object-resolution-ai-review-v1'
  );

SET @object_review_rows = ROW_COUNT();
SELECT @field_review_rows AS field_review_rows, @object_review_rows AS blocked_object_rows;
COMMIT;
`;
}

const options = parseArgs(process.argv.slice(2));
const review = JSON.parse(await readFile(resolve(options.input), "utf8"));
const validation = validateReview(review);
const report = {
  schemaVersion: 1,
  auditVersion: "ra2yr-ai-mobile-review-v1",
  generatedAt: new Date().toISOString(),
  reviewer: REVIEWER,
  humanSignature: false,
  countsForReleaseApproval: false,
  contentVersion: review.contentVersion,
  sourceFile: review.sourceFile,
  ...validation,
};
await mkdir(dirname(resolve(options.report)), { recursive: true });
await writeFile(resolve(options.report), `${JSON.stringify(report, null, 2)}\n`, "utf8");
if (validation.anomalies.length > 0) {
  throw new Error(`AI review validation failed with ${validation.anomalies.length} anomalies; see ${options.report}`);
}
await mkdir(dirname(resolve(options.out)), { recursive: true });
await writeFile(resolve(options.out), generateSql(options, review), "utf8");
process.stdout.write(`${JSON.stringify({ ...validation, anomalies: validation.anomalies.length })}\n`);
