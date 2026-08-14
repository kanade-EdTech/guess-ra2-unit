#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "guess-ra2-raw-sql-test-"));
const jsonPath = join(temporaryDirectory, "parsed.json");
const sqlPath = join(temporaryDirectory, "import.sql");

try {
  const parseResult = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/parse-westwood-ini.mjs"),
      "--encoding",
      "utf-8",
      "--out",
      jsonPath,
      resolve("tests/fixtures/sample-rules.ini"),
    ],
    { encoding: "utf8" },
  );
  assert.equal(parseResult.status, 0, parseResult.stderr);

  const sqlResult = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/raw-json-to-sql.mjs"),
      "--input",
      jsonPath,
      "--out",
      sqlPath,
      "--version",
      "synthetic-test-1",
      "--ruleset",
      "1",
      "--database",
      "guess_ra2_unit_test",
    ],
    { encoding: "utf8" },
  );
  assert.equal(sqlResult.status, 0, sqlResult.stderr);

  const sql = await readFile(sqlPath, "utf8");
  assert.match(sql, /USE `guess_ra2_unit_test`;/);
  assert.match(sql, /VALUES \('synthetic-test-1', 1, 'draft'/);
  assert.match(sql, /'westwood-ini-v2'/);
  assert.match(sql, /INSERT INTO `raw_ini_lines`/);
  assert.match(sql, /'InfantryTypes'/);
  assert.match(sql, /'ExampleRifle'/);
  assert.match(sql, /'Damage', '15', '15', NULL/);
  assert.match(sql, /INSERT INTO `raw_ini_diagnostics`/);
  assert.match(sql, /'MISSING_REGISTERED_SECTION'/);
  assert.match(sql, /COMMIT;/);
  process.stdout.write("raw-json-to-sql v2: OK\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
