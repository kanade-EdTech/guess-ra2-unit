import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { civilianMobileReason, isEngineerCapturableNeutralBuilding } from "../../scripts/content/content-eligibility.mjs";
import { deriveEngineerCapturableNeutralBuildings } from "../../scripts/content/derive-neutral-buildings.mjs";

const rawRules = JSON.parse(await readFile("content/staging/raw-rules.json", "utf8"));
const source = rawRules.sources.find(({ fileName }) => fileName === "rulesmd.ini");
const section = (name) => source.sections.find((candidate) => candidate.name === name);

test("civilian people, animals and civilian vehicles are excluded", () => {
  assert.equal(civilianMobileReason(section("CIV1"), "CIV1"), "explicit-civilian");
  assert.equal(civilianMobileReason(section("ALL"), "ALL"), "civilian-or-animal-registry-id");
  assert.equal(civilianMobileReason(section("CAR"), "CAR"), "civilian-or-animal-registry-id");
});

test("miners, engineers and armed support craft are not classified as civilians", () => {
  for (const internalId of ["HARV", "CMIN", "ENGINEER", "SENGINEER", "CDEST"]) {
    assert.equal(civilianMobileReason(section(internalId), internalId), null, internalId);
  }
});

test("only neutral buildings requiring an engineer pass the capture gate", () => {
  assert.equal(isEngineerCapturableNeutralBuilding(section("CAOILD")), true);
  assert.equal(isEngineerCapturableNeutralBuilding(section("CAEAST01")), false);
  assert.equal(isEngineerCapturableNeutralBuilding(section("NAPOWR")), false);
  assert.deepEqual(deriveEngineerCapturableNeutralBuildings(source).map(({ internalId }) => internalId), [
    "CAHOSP", "CAMACH", "CAOUTP", "CATHOSP", "CAAIRP", "CAOILD", "CASLAB", "CAPOWR",
  ]);
});
