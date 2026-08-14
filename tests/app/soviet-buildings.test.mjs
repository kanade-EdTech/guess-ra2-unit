import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { deriveAllSovietBuildings } from "../../scripts/content/derive-soviet-buildings.mjs";

const rawRules = JSON.parse(await readFile("content/staging/raw-rules.json", "utf8"));
const source = rawRules.sources.find(({ fileName }) => fileName === "rulesmd.ini");
const buildings = deriveAllSovietBuildings(source);
const byId = new Map(buildings.map((building) => [building.internalId, building]));

test("Soviet construction chain produces the expected registered buildings", () => {
  assert.deepEqual([...byId.keys()].sort(), [
    "NABNKR", "NACNST", "NADEPT", "NAFLAK", "NAHAND", "NAINDP", "NAIRON", "NALASR", "NAMISL",
    "NANRCT", "NAPOWR", "NARADR", "NAREFN", "NATECH", "NAWALL", "NAWEAP", "NAYARD", "TESLA",
  ].sort());
  assert.equal(byId.has("GAPOWR"), false);
  assert.equal(byId.has("YAPOWR"), false);
});

test("building classification uses direct defensive evidence", () => {
  const fields = (id) => Object.fromEntries(byId.get(id).fields.map((field) => [field.fieldName, field.proposedValue]));
  assert.equal(fields("TESLA").unitType, "defense-building");
  assert.equal(fields("NAWALL").unitType, "defense-building");
  assert.equal(fields("NABNKR").unitType, "defense-building");
  assert.equal(fields("NAIRON").unitType, "production-building");
  assert.deepEqual(fields("NATECH").factions, ["soviets"]);
});
