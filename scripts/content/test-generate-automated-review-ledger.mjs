#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(join(tmpdir(), "guess-ra2-ledger-test-"));
try {
  const input = join(directory, "input.json");
  const output = join(directory, "output.sql");
  const reportPath = join(directory, "report.json");
  const fieldNames = ["factions", "unitType", "transportCapacity", "turretType", "weapons", "range", "dps", "techTier", "footprint", "controlType", "cost"];
  const fields = fieldNames.map((fieldName) => ({
    fieldName,
    proposedValue: fieldName === "factions" ? ["yuri"] : null,
    confidence: ["factions", "controlType"].includes(fieldName) ? "manual-required" : "derived",
    warningCode: fieldName === "factions" ? "FACTION_REQUIRES_HUMAN_REVIEW" : fieldName === "controlType" ? "CONTROL_MECHANICS_REQUIRE_REVIEW" : null,
    derivationRule: `ra2yr-field-derivation-v2:${fieldName}`,
  }));
  const objects = [];
  for (let index = 0; index < 155; index += 1) {
    objects.push({ internalId: `U${index}`, registryKind: "infantry", registryOrder: index, fields });
  }
  objects.push(
    { internalId: "M1", registryKind: "vehicle", registryOrder: 999, reviewDecision: "missing", fields: [] },
    { internalId: "M2", registryKind: "aircraft", registryOrder: 999, reviewDecision: "missing", fields: [] },
  );
  await writeFile(input, JSON.stringify({
    contentVersion: "test-v1",
    sourceFile: { fileName: "rulesmd.ini", sha256: "0".repeat(64) },
    objects,
  }));
  const result = spawnSync(process.execPath, [
    resolve("scripts/content/generate-automated-review-ledger.mjs"),
    "--input", input,
    "--out", output,
    "--report", reportPath,
    "--database", "guess_ra2_unit_test",
  ], { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  assert.equal(report.summary.fieldResultCount, 1705);
  assert.equal(report.summary.blockedObjects, 2);
  assert.equal(report.summary.fieldPassCount, 1395);
  assert.equal(report.summary.humanReviewRequiredCount, 310);
  assert.equal(report.automatedReviewComplete, true);
  assert.equal(report.releaseReviewComplete, false);
  const sql = await readFile(output, "utf8");
  assert.match(sql, /INSERT IGNORE INTO automated_review_runs/);
  assert.match(sql, /INSERT IGNORE INTO `automated_review_results`/);
  assert.match(sql, /'human-review-required'/);
  assert.match(sql, /'blocked'/);
  process.stdout.write("generate-automated-review-ledger: OK\n");
} finally {
  await rm(directory, { recursive: true, force: true });
}
