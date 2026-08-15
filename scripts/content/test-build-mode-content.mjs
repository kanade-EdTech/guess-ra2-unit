#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const builderPath = resolve("scripts/content/build-preview-content.mjs");
const outputPath = resolve("apps/preview/data/preview-units.json");

function build() {
  const result = spawnSync(process.execPath, [builderPath], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

build();
const first = await readFile(outputPath);
build();
const second = await readFile(outputPath);

assert.equal(sha256(first), sha256(second));
const content = JSON.parse(second.toString("utf8"));
assert.equal(content.schemaVersion, 4);
assert.equal(content.modes.ra2.sourceFile, "rules.ini");
assert.equal(content.modes.yr.sourceFile, "rulesmd.ini");
assert.equal(content.modes.ra2.coverage.sourceRecords, 94);
assert.equal(content.modes.yr.coverage.sourceRecords, 125);

process.stdout.write("build-mode-content: OK (two isolated deterministic snapshots)\n");
