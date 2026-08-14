#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "guess-ra2-field-derivation-test-"));
const parsedPath = join(temporaryDirectory, "parsed.json");
const sqlPath = join(temporaryDirectory, "fields.sql");
const reportPath = join(temporaryDirectory, "review.json");

try {
  const parse = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/parse-westwood-ini.mjs"),
      "--encoding",
      "utf-8",
      "--out",
      parsedPath,
      resolve("tests/fixtures/candidate-registry.ini"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(parse.status, 0, parse.stderr);

  const derive = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/derive-candidate-fields.mjs"),
      "--input",
      parsedPath,
      "--out",
      sqlPath,
      "--report",
      reportPath,
      "--version",
      "synthetic-candidate-v1",
      "--source",
      "candidate-registry.ini",
      "--database",
      "guess_ra2_unit_test",
    ],
    { encoding: "utf8" },
  );
  assert.equal(derive.status, 0, derive.stderr);

  const report = JSON.parse(await readFile(reportPath, "utf8"));
  assert.deepEqual(report.summary, {
    registeredMobileObjects: 4,
    resolvedObjects: 2,
    blockedObjects: 2,
    derivedFieldRows: 22,
    manualReviewFieldRows: 6,
  });
  assert.equal(report.objects[2].reviewDecision, "blocked-duplicate-registry-alias");
  assert.equal(report.objects[3].reviewDecision, "blocked-missing-or-ambiguous-section");

  const sql = await readFile(sqlPath, "utf8");
  assert.match(sql, /USE `guess_ra2_unit_test`;/);
  assert.match(sql, /`version_key` = 'synthetic-candidate-v1'/);
  assert.match(sql, /ra2yr-field-derivation-v2:unit-type/);
  assert.match(sql, /SET `status` = 'review'/);
  assert.match(sql, /COMMIT;/);
  process.stdout.write("derive-candidate-fields: OK (review batch and idempotent SQL)/n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
