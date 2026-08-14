#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const AUDIT_VERSION = "ra2yr-automated-mobile-review-v1";
const DERIVATION_PREFIX = "ra2yr-field-derivation-v2:";
const REVIEWER = "Codex 自动审核器";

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
      "Usage: node scripts/content/generate-automated-review-ledger.mjs " +
        "--input content/staging/yuri-mobile-review-v2.json " +
        "--out content/staging/import-automated-review-ledger.sql " +
        "--report content/staging/automated-review-final-report.json",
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
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")}'`;
}

function jsonSql(value) {
  return value === null || value === undefined ? "NULL" : sqlString(JSON.stringify(value));
}

function buildReport(review) {
  const outcomes = { pass: 0, humanReviewRequired: 0, blocked: 0 };
  const warningCounts = {};
  const objects = review.objects.map((object) => {
    if (object.fields.length === 0) {
      outcomes.blocked += 1;
      return {
        internalId: object.internalId,
        registryKind: object.registryKind,
        registryOrder: object.registryOrder,
        outcome: "blocked",
        reason: object.reviewDecision,
      };
    }
    const fieldResults = object.fields.map((field) => {
      const outcome = field.confidence === "manual-required" ? "human-review-required" : "pass";
      if (outcome === "pass") outcomes.pass += 1;
      else {
        outcomes.humanReviewRequired += 1;
        warningCounts[field.warningCode] = (warningCounts[field.warningCode] ?? 0) + 1;
      }
      return {
        fieldName: field.fieldName,
        outcome,
        warningCode: field.warningCode,
        proposedValue: field.proposedValue,
        derivationRule: field.derivationRule,
      };
    });
    return {
      internalId: object.internalId,
      registryKind: object.registryKind,
      registryOrder: object.registryOrder,
      outcome: fieldResults.some(({ outcome }) => outcome === "human-review-required")
        ? "human-review-required"
        : "pass",
      fieldResults,
    };
  });
  return {
    schemaVersion: 1,
    auditVersion: AUDIT_VERSION,
    derivationRulePrefix: DERIVATION_PREFIX,
    generatedAt: review.generatedAt,
    reviewer: REVIEWER,
    humanSignature: false,
    countsForReleaseApproval: false,
    automatedReviewComplete: true,
    releaseReviewComplete: false,
    contentVersion: review.contentVersion,
    sourceFile: review.sourceFile,
    summary: {
      registeredObjects: review.objects.length,
      resolvedObjects: review.objects.filter(({ fields }) => fields.length > 0).length,
      blockedObjects: outcomes.blocked,
      fieldPassCount: outcomes.pass,
      humanReviewRequiredCount: outcomes.humanReviewRequired,
      fieldResultCount: outcomes.pass + outcomes.humanReviewRequired,
      warningCounts,
    },
    objects,
  };
}

function resultStatements(object, reviewRunVariable) {
  if (!object.fieldResults) {
    return `INSERT IGNORE INTO \`automated_review_results\`
  (\`review_run_id\`, \`candidate_id\`, \`scope\`, \`field_name\`, \`outcome\`,
   \`warning_code\`, \`proposed_value_json\`, \`evidence_json\`)
SELECT
  ${reviewRunVariable}, co.id, 'object', NULL, 'blocked', 'MISSING_REGISTERED_SECTION', NULL,
  JSON_OBJECT('auditVersion', ${sqlString(AUDIT_VERSION)}, 'reason', ${sqlString(object.reason)})
FROM \`candidate_objects\` co
WHERE co.source_file_id = @source_file_id
  AND co.registry_kind = ${sqlString(object.registryKind)}
  AND co.registry_order = ${object.registryOrder};`;
  }
  return object.fieldResults.map((field) => `INSERT IGNORE INTO \`automated_review_results\`
  (\`review_run_id\`, \`candidate_id\`, \`scope\`, \`field_name\`, \`outcome\`,
   \`warning_code\`, \`proposed_value_json\`, \`evidence_json\`)
SELECT
  ${reviewRunVariable}, co.id, 'field', ${sqlString(field.fieldName)}, ${sqlString(field.outcome)},
  ${sqlString(field.warningCode)}, ${jsonSql(field.proposedValue)},
  JSON_OBJECT(
    'auditVersion', ${sqlString(AUDIT_VERSION)},
    'derivationRule', ${sqlString(field.derivationRule)},
    'humanSignature', FALSE,
    'countsForReleaseApproval', FALSE
  )
FROM \`candidate_objects\` co
WHERE co.source_file_id = @source_file_id
  AND co.registry_kind = ${sqlString(object.registryKind)}
  AND co.registry_order = ${object.registryOrder};`).join("\n\n");
}

function generateSql(options, report, reportSha256) {
  const statements = [
    "-- Generated immutable automated review ledger; never counts as human release approval.",
    `USE \`${options.database}\`;`,
    "START TRANSACTION;",
    "SET @content_version_id = NULL;",
    `SELECT id INTO @content_version_id FROM content_versions WHERE version_key = ${sqlString(report.contentVersion)} LIMIT 1;`,
    "SET @source_file_id = NULL;",
    `SELECT id INTO @source_file_id FROM source_files WHERE content_version_id = @content_version_id AND file_name = ${sqlString(report.sourceFile.fileName)} LIMIT 1;`,
    "INSERT IGNORE INTO automated_review_runs",
    "  (content_version_id, source_file_id, audit_version, derivation_rule_prefix, status, reviewer,",
    "   human_signature, counts_for_release_approval, resolved_object_count, blocked_object_count,",
    "   field_pass_count, human_review_required_count, report_sha256)",
    `VALUES (@content_version_id, @source_file_id, ${sqlString(report.auditVersion)}, ${sqlString(report.derivationRulePrefix)},`,
    `  'completed', ${sqlString(REVIEWER)}, FALSE, FALSE, ${report.summary.resolvedObjects}, ${report.summary.blockedObjects},`,
    `  ${report.summary.fieldPassCount}, ${report.summary.humanReviewRequiredCount}, ${sqlString(reportSha256)});`,
    `SELECT id INTO @review_run_id FROM automated_review_runs WHERE source_file_id = @source_file_id AND audit_version = ${sqlString(report.auditVersion)} AND derivation_rule_prefix = ${sqlString(report.derivationRulePrefix)} LIMIT 1;`,
  ];
  if (report.summary.fieldResultCount + report.summary.blockedObjects !== 1707) {
    throw new Error("Expected 1705 field results and 2 object results");
  }
  statements.push(
    ...report.objects.map((object) => resultStatements(object, "@review_run_id")),
    "SELECT COUNT(*) AS result_rows FROM automated_review_results WHERE review_run_id = @review_run_id;",
    "COMMIT;",
    "",
  );
  return statements.join("\n\n");
}

const options = parseArgs(process.argv.slice(2));
const review = JSON.parse(await readFile(resolve(options.input), "utf8"));
const report = buildReport(review);
const canonicalReport = `${JSON.stringify(report, null, 2)}\n`;
const reportSha256 = createHash("sha256").update(canonicalReport).digest("hex");
await mkdir(dirname(resolve(options.report)), { recursive: true });
await writeFile(resolve(options.report), canonicalReport, "utf8");
await mkdir(dirname(resolve(options.out)), { recursive: true });
await writeFile(resolve(options.out), generateSql(options, report, reportSha256), "utf8");
process.stdout.write(`${JSON.stringify({ ...report.summary, reportSha256 })}\n`);
