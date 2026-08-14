#!/usr/bin/env node

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const temporaryDirectory = await mkdtemp(join(tmpdir(), "guess-ra2-ini-test-"));

function parse(fixture, outputName) {
  const outputPath = join(temporaryDirectory, outputName);
  const result = spawnSync(
    process.execPath,
    [
      resolve("scripts/content/parse-westwood-ini.mjs"),
      "--encoding",
      "utf-8",
      "--out",
      outputPath,
      resolve(fixture),
    ],
    { encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return outputPath;
}

function reconstruct(lines) {
  const ending = { crlf: "\r\n", lf: "\n", cr: "\r", eof: "" };
  return lines.map(({ rawText, lineEnding }) => rawText + ending[lineEnding]).join("");
}

try {
  const samplePath = parse("tests/fixtures/sample-rules.ini", "sample.json");
  const repeatedPath = parse("tests/fixtures/sample-rules.ini", "sample-repeated.json");
  const parsed = JSON.parse(await readFile(samplePath, "utf8"));

  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.parserVersion, "westwood-ini-v2");
  assert.equal(parsed.sources.length, 1);
  assert.equal(parsed.sources[0].sectionCount, 3);
  assert.equal(parsed.sources[0].propertyCount, 11);
  assert.equal(parsed.sources[0].diagnosticCount, 1);
  assert.equal(parsed.sources[0].diagnostics[0].code, "MISSING_REGISTERED_SECTION");
  assert.equal(parsed.sources[0].sections[1].name, "E1");
  assert.deepEqual(
    parsed.sources[0].sections[1].properties.map(({ name, value }) => [name, value]),
    [
      ["UIName", "Name:E1"],
      ["Name", "Example Infantry"],
      ["Owner", "British,French,Germans,Americans,Alliance"],
      ["Primary", "ExampleRifle"],
      ["Cost", "200"],
      ["Passengers", "0"],
    ],
  );
  assert.equal(reconstruct(parsed.sources[0].lines), await readFile("tests/fixtures/sample-rules.ini", "utf8"));
  assert.equal(await readFile(samplePath, "utf8"), await readFile(repeatedPath, "utf8"));

  const edgePath = parse("tests/fixtures/westwood-edge-cases.ini", "edge.json");
  const edge = JSON.parse(await readFile(edgePath, "utf8")).sources[0];
  assert.equal(edge.sectionCount, 5);
  assert.equal(edge.propertyCount, 11);
  assert.equal(edge.sections[1].name, "VIRUS");
  assert.equal(edge.sections[4].name, "MirageWH");
  assert.equal(edge.sections[1].commentText.trim(), "registered unit");
  assert.deepEqual(
    edge.sections[1].properties.find(({ name }) => name === "TechLevel"),
    {
      name: "TechLevel",
      value: "1",
      rawValue: "1;-1",
      commentText: "-1",
      normalizationRule: "semicolon-comment-v1",
      order: 1,
      sourceLine: 8,
    },
  );
  assert.deepEqual(
    new Set(edge.diagnostics.map(({ code }) => code)),
    new Set([
      "DUPLICATE_PROPERTY",
      "SECTION_CASE_COLLISION",
      "MISSING_REGISTERED_SECTION",
      "UNPARSED_LINE",
    ]),
  );
  assert.equal(edge.lines.at(-1).kind, "unparsed");
  assert.equal(reconstruct(edge.lines), await readFile("tests/fixtures/westwood-edge-cases.ini", "utf8"));
  process.stdout.write("parse-westwood-ini v2: OK\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
