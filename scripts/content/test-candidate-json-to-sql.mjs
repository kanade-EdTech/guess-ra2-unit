#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "guess-ra2-candidate-sql-test-"));
const jsonPath = join(temporaryDirectory, "parsed.json");
const sqlPath = join(temporaryDirectory, "candidates.sql");
const reportPath = join(temporaryDirectory, "report.json");

try {
  const parseResult = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/parse-westwood-ini.mjs"),
      "--encoding",
      "utf-8",
      "--out",
      jsonPath,
      resolve("tests/fixtures/candidate-registry.ini"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(parseResult.status, 0, parseResult.stderr);

  const candidateResult = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/candidate-json-to-sql.mjs"),
      "--input",
      jsonPath,
      "--out",
      sqlPath,
      "--report",
      reportPath,
      "--version",
      "synthetic-candidate-v1",
      "--database",
      "guess_ra2_unit_test",
    ],
    { encoding: "utf8" },
  );
  assert.equal(candidateResult.status, 0, candidateResult.stderr);

  const report = JSON.parse(await readFile(reportPath, "utf8"));
  assert.equal(report.generatorVersion, "candidate-registry-v1");
  assert.equal(report.sources[0].candidateCount, 4);
  assert.equal(report.sources[0].uniqueNormalizedIds, 3);
  assert.deepEqual(report.sources[0].statusCounts, {
    normalized: 1,
    review: 1,
    missing: 1,
    alias: 1,
    rejected: 0,
    promoted: 0,
  });

  const sql = await readFile(sqlPath, "utf8");
  assert.match(sql, /USE `guess_ra2_unit_test`;/);
  assert.match(sql, /'synthetic-candidate-v1'/);
  assert.match(sql, /'sourceSection'/);
  assert.match(sql, /'CASE_INSENSITIVE_SECTION_MATCH'/);
  assert.match(sql, /'DUPLICATE_REGISTRY_ID'/);
  assert.match(sql, /'MISSING_REGISTERED_SECTION'/);
  assert.match(sql, /COMMIT;/);
  process.stdout.write("candidate-json-to-sql v1: OK\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
