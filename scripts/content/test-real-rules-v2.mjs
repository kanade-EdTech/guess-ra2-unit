#!/usr/bin/env node

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const RULES = [
  {
    path: "rules.ini",
    sha256: "fd1e95cea0306ea78049dc81c8cd816e18c28c496872a1ff02edd50bd082062f",
    lineCount: 23126,
    sectionCount: 1191,
    propertyCount: 17475,
    diagnosticCount: 11,
  },
  {
    path: "rulesmd.ini",
    sha256: "06761dd7f714e7d9400216ec3c06109ec5c1461f6a0727be7401eb9d8b0f6d05",
    lineCount: 31061,
    sectionCount: 1478,
    propertyCount: 23379,
    diagnosticCount: 11,
  },
];

function reconstruct(lines) {
  const endings = { crlf: "\r\n", lf: "\n", cr: "\r", eof: "" };
  return lines.map(({ rawText, lineEnding }) => rawText + endings[lineEnding]).join("");
}

for (const rules of RULES) {
  try {
    await access(rules.path);
  } catch {
    process.stdout.write("real-rules-v2: SKIP (local rules.ini/rulesmd.ini are not present)\n");
    process.exit(0);
  }
}

const temporaryDirectory = await mkdtemp(join(tmpdir(), "guess-ra2-real-ini-test-"));
const firstOutput = join(temporaryDirectory, "first.json");
const secondOutput = join(temporaryDirectory, "second.json");

try {
  for (const output of [firstOutput, secondOutput]) {
    const result = spawnSync(
      process.execPath,
      [
        resolve("scripts/content/parse-westwood-ini.mjs"),
        "--encoding",
        "windows-1252",
        "--out",
        output,
        ...RULES.map(({ path }) => resolve(path)),
      ],
      { encoding: "utf8", maxBuffer: 1024 * 1024 },
    );
    assert.equal(result.status, 0, result.stderr);
  }

  assert.equal(await readFile(firstOutput, "utf8"), await readFile(secondOutput, "utf8"));
  const parsed = JSON.parse(await readFile(firstOutput, "utf8"));
  assert.equal(parsed.schemaVersion, 2);

  for (let index = 0; index < RULES.length; index += 1) {
    const expected = RULES[index];
    const actual = parsed.sources[index];
    assert.equal(actual.sha256, expected.sha256);
    assert.equal(actual.lineCount, expected.lineCount);
    assert.equal(actual.sectionCount, expected.sectionCount);
    assert.equal(actual.propertyCount, expected.propertyCount);
    assert.equal(actual.diagnosticCount, expected.diagnosticCount);
    assert.equal(
      createHash("sha256").update(Buffer.from(reconstruct(actual.lines), "latin1")).digest("hex"),
      expected.sha256,
    );
    assert.equal(actual.sections.filter(({ name }) => name === "MirageWH").length, 1);
  }

  const yuriDiagnostics = new Set(parsed.sources[1].diagnostics.map(({ code }) => code));
  assert(yuriDiagnostics.has("SECTION_CASE_COLLISION"));
  assert(yuriDiagnostics.has("DUPLICATE_REGISTRY_ID"));
  assert(yuriDiagnostics.has("MISSING_REGISTERED_SECTION"));
  process.stdout.write("real-rules-v2: OK (deterministic, reconstructable, expected diagnostics)\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
