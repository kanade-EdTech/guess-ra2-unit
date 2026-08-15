#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const includeRealRules = process.argv.includes("--include-real-rules");
const contentTests = [
  "test-parse-westwood-ini.mjs",
  "test-raw-json-to-sql.mjs",
  "test-candidate-json-to-sql.mjs",
  "test-derive-candidate-fields.mjs",
  "test-derive-unit-fields.mjs",
  "test-generate-ai-mobile-review.mjs",
  "test-generate-automated-review-ledger.mjs",
  "test-build-mode-content.mjs",
  "test-real-rules-v2.mjs",
];

function run(label, command, args, options = {}) {
  process.stdout.write(`\n=== ${label} ===\n`);
  const result = spawnSync(command, args, {
    cwd: resolve("."),
    stdio: "inherit",
    shell: false,
    ...options,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${label} failed with exit code ${result.status}`);
}

async function collectModules(directory) {
  const modules = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if ([".git", ".tmp", "node_modules"].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) modules.push(...await collectModules(path));
    if (entry.isFile() && entry.name.endsWith(".mjs")) modules.push(path);
  }
  return modules;
}

function assertNoTrackedLocalArtifacts() {
  const result = spawnSync("git", ["ls-files"], { encoding: "utf8", shell: false });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const tracked = result.stdout.split(/\r?\n/u).filter(Boolean);
  const forbidden = tracked.filter((path) =>
    path === "rules.ini"
    || path === "rulesmd.ini"
    || path.startsWith("content/staging/")
    || path.startsWith("apps/preview/data/")
    || path.startsWith("local-data/backups/")
    || path.startsWith(".tmp/"));
  assert.deepEqual(forbidden, [], `Local/generated artifacts are tracked: ${forbidden.join(", ")}`);
  process.stdout.write("release-boundary: OK (real INI, generated content, backups, and temp data are untracked)\n");
}

for (const modulePath of await collectModules(resolve("."))) {
  run(`syntax ${modulePath.slice(resolve(".").length + 1)}`, process.execPath, ["--check", modulePath]);
}

for (const testFile of contentTests) {
  run(`content ${testFile}`, process.execPath, [resolve("scripts/content", testFile)]);
}

run("application/domain/API tests", process.execPath, ["--test", "tests/app/*.test.mjs"], {
  shell: true,
});

const mysqlHome = process.env.RA2_MYSQL_HOME || "D:\\Tools\\MySQL\\Server8.0";
const mysqlPort = process.env.RA2_TEST_MYSQL_PORT || "33307";
const databaseArgs = [
  "-NoProfile",
  "-ExecutionPolicy", "Bypass",
  "-File", resolve("scripts/database/validate-schema.ps1"),
  "-MySqlHome", mysqlHome,
  "-Port", mysqlPort,
];
if (includeRealRules) databaseArgs.push("-IncludeRealRules");
run(
  includeRealRules ? "isolated MySQL contracts with real INI" : "isolated MySQL contracts",
  "powershell",
  databaseArgs,
);

run("whitespace/error-marker check", "git", ["diff", "--check"]);
assertNoTrackedLocalArtifacts();

process.stdout.write(`\nFULL_ACCEPTANCE_OK${includeRealRules ? " (real INI included)" : ""}\n`);
