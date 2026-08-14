#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const directory = await mkdtemp(join(tmpdir(), "guess-ra2-ai-review-test-"));
try {
  const input = join(directory, "review.json");
  const out = join(directory, "review.sql");
  const report = join(directory, "audit.json");
  const fields = [
    ["factions", ["yuri"], "manual-required", "FACTION_REQUIRES_HUMAN_REVIEW"],
    ["unitType", "infantry", "derived", null],
    ["transportCapacity", 0, "derived", null],
    ["turretType", "none", "derived", null],
    ["weapons", { primary: "MindControl", deployed: "PsiWave" }, "manual-required", "WEAPON_ROLE_REQUIRES_REVIEW"],
    ["range", 7, "derived", null],
    ["dps", null, "derived", null],
    ["techTier", "t2-radar", "derived", null],
    ["footprint", "<1", "exact", null],
    ["controlType", "immune", "manual-required", "CONTROL_MECHANICS_REQUIRE_REVIEW"],
    ["cost", 800, "exact", null],
  ].map(([fieldName, proposedValue, confidence, warningCode]) => ({
    fieldName,
    proposedValue,
    confidence,
    warningCode,
    derivationRule: `ra2yr-field-derivation-v2:${fieldName}`,
    evidence: { sourceFile: "rulesmd.ini", sectionName: "YURI" },
  }));
  await writeFile(input, JSON.stringify({
    contentVersion: "test-v1",
    sourceFile: { fileName: "rulesmd.ini", sha256: "0".repeat(64) },
    objects: [
      { internalId: "YURI", fields },
      { internalId: "MISSING", fields: [] },
    ],
  }));
  const result = spawnSync(process.execPath, [
    resolve("scripts/content/generate-ai-mobile-review.mjs"),
    "--input", input,
    "--out", out,
    "--report", report,
    "--database", "guess_ra2_unit_test",
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const audit = JSON.parse(await readFile(report, "utf8"));
  assert.equal(audit.manualFieldRows, 3);
  assert.equal(audit.blockedObjects, 1);
  assert.equal(audit.anomalies.length, 0);
  assert.equal(audit.humanSignature, false);
  const sql = await readFile(out, "utf8");
  assert.match(sql, /'needs-review'/);
  assert.match(sql, /humanSignature', FALSE/);
  assert.match(sql, /decision IN \('approve', 'override'\)/);
  assert.match(sql, /ra2yr-object-resolution-ai-review-v1/);
  assert.match(sql, /COMMIT;/);
  process.stdout.write("generate-ai-mobile-review: OK\n");
} finally {
  await rm(directory, { recursive: true, force: true });
}
