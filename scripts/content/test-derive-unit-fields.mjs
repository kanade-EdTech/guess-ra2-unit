#!/usr/bin/env node

import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { createDerivationContext, deriveAllFields } from "./derive-unit-fields.mjs";

function section(name, properties, order = 0) {
  return {
    name,
    order,
    sourceLine: order + 1,
    properties: Object.entries(properties).map(([propertyName, propertyValue], propertyOrder) => ({
      name: propertyName,
      value: String(propertyValue),
      order: propertyOrder,
      sourceLine: order + propertyOrder + 2,
    })),
  };
}

function fieldsByName(source, sectionName, registryKind) {
  const objectSection = source.sections.find((candidate) => candidate.name === sectionName);
  return Object.fromEntries(
    deriveAllFields(createDerivationContext(source, objectSection, registryKind)).map((field) => [field.fieldName, field]),
  );
}

const synthetic = {
  fileName: "synthetic.ini",
  sections: [
    section("General", { PrerequisiteRadar: "RADAR_A", PrerequisiteTech: "LAB_A" }),
    section("TEST", {
      Owner: "British",
      Primary: "TESTGUN",
      Turret: "yes",
      OpportunityFire: "yes",
      Passengers: "12",
      TechLevel: "3",
      Prerequisite: "RADAR",
      Cost: "900",
    }, 10),
    section("TESTGUN", { Damage: "60", ROF: "30", Burst: "2", Range: "5", Warhead: "TESTWH" }, 20),
    section("TESTWH", {}, 30),
  ],
};
const syntheticFields = fieldsByName(synthetic, "TEST", "vehicle");
assert.equal(Object.keys(syntheticFields).length, 11);
assert.deepEqual(syntheticFields.factions.proposedValue, ["allies"]);
assert.equal(syntheticFields.transportCapacity.proposedValue, 12);
assert.equal(syntheticFields.turretType.proposedValue, "free");
assert.equal(syntheticFields.range.proposedValue, 5);
assert.equal(syntheticFields.dps.proposedValue, 60);
assert.equal(syntheticFields.techTier.proposedValue, "t2-radar");
assert.equal(syntheticFields.footprint.proposedValue, "<1");
assert.equal(syntheticFields.cost.proposedValue, 900);
for (const field of Object.values(syntheticFields)) {
  if (field.confidence === "manual-required") assert(field.warningCode);
}

try {
  await access("content/staging/raw-rules.json");
} catch {
  process.stdout.write("derive-unit-fields: OK; real golden samples SKIP (parsed local rules are absent)\n");
  process.exit(0);
}

const parsed = JSON.parse(await readFile("content/staging/raw-rules.json", "utf8"));
const source = parsed.sources.find(({ fileName }) => fileName === "rulesmd.ini");
assert(source, "rulesmd.ini was not found in parsed input");

const expected = {
  E1: { kind: "infantry", factions: ["allies"], unitType: "infantry", transportCapacity: 0, turretType: "none", range: 4, dps: 11.25, techTier: "t1", cost: 200 },
  MTNK: { kind: "vehicle", factions: ["allies"], unitType: "vehicle", turretType: "free", dps: 16.25, techTier: "t1", cost: 700 },
  LCRF: { kind: "vehicle", factions: ["allies"], unitType: "naval", transportCapacity: 12, techTier: "t1", cost: 900 },
  SAPC: { kind: "vehicle", factions: ["soviets"], unitType: "naval", transportCapacity: 12, techTier: "t1", cost: 900 },
  YHVR: { kind: "vehicle", factions: ["yuri"], unitType: "naval", transportCapacity: 12, techTier: "t1", cost: 900 },
  ORCA: { kind: "aircraft", factions: ["allies"], unitType: "aircraft-only", range: 6, dps: 225, techTier: "t2-radar", cost: 1200 },
  ZEP: { kind: "vehicle", factions: ["soviets"], unitType: "aircraft-only", techTier: "t3-lab", cost: 2000 },
  DISK: { kind: "vehicle", factions: ["yuri"], unitType: "aircraft-only", techTier: "t3-lab", cost: 1750 },
  YURI: { kind: "infantry", factions: ["yuri"], unitType: "infantry", turretType: "none", range: 7, dps: null, techTier: "t2-radar", controlType: "immune", cost: 800 },
  YURIPR: { kind: "infantry", factions: ["yuri"], unitType: "infantry", turretType: "none", range: 7, dps: null, techTier: "t3-lab", controlType: "immune", cost: 1500 },
  SMIN: { kind: "vehicle", factions: ["yuri"], unitType: "vehicle", turretType: "free", techTier: "t1", cost: 1500 },
  CAOS: { kind: "vehicle", factions: ["yuri"], unitType: "vehicle", turretType: "none", dps: null, techTier: "t1", cost: 800 },
  SCHP: { kind: "vehicle", factions: ["soviets"], unitType: "aircraft-only", turretType: "stationary-only", techTier: "t3-lab", cost: 1400 },
  MIND: { kind: "vehicle", factions: ["yuri"], unitType: "vehicle", dps: null, techTier: "t3-lab", controlType: "immune", cost: 1750 },
};

for (const [internalId, expectations] of Object.entries(expected)) {
  const { kind, ...fieldExpectations } = expectations;
  const fields = fieldsByName(source, internalId, kind);
  assert.equal(Object.keys(fields).length, 11, `${internalId}: eleven fields`);
  for (const [fieldName, expectedValue] of Object.entries(fieldExpectations)) {
    assert.deepEqual(fields[fieldName].proposedValue, expectedValue, `${internalId}.${fieldName}`);
  }
  assert.equal(fields.footprint.proposedValue, "<1", `${internalId}.footprint`);
}

process.stdout.write("derive-unit-fields: OK (11 pure derivers and Yuri's Revenge golden mobile samples)\n");
