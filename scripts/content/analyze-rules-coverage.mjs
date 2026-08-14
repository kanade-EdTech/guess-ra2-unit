#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const REGISTRIES = {
  InfantryTypes: "infantry",
  VehicleTypes: "vehicle",
  AircraftTypes: "aircraft",
  BuildingTypes: "building",
};

function properties(section) {
  const result = new Map();
  for (const property of section?.properties ?? []) {
    result.set(property.name.toLowerCase(), property.value);
  }
  return result;
}

function registryIds(section) {
  return (section?.properties ?? [])
    .filter(({ name }) => /^\d+$/.test(name))
    .sort((left, right) => Number(left.name) - Number(right.name))
    .map(({ value }) => value.trim())
    .filter(Boolean);
}

function truthy(value) {
  return /^(yes|true|1)$/i.test(value ?? "");
}

function sectionResolver(sections) {
  const exact = new Map();
  const folded = new Map();
  for (const section of sections) {
    if (!exact.has(section.name)) exact.set(section.name, []);
    exact.get(section.name).push(section);
    const key = section.name.toLowerCase();
    if (!folded.has(key)) folded.set(key, []);
    folded.get(key).push(section);
  }

  return (name) => {
    if (!name) return null;
    const exactMatches = exact.get(name) ?? [];
    if (exactMatches.length === 1) return exactMatches[0];
    const foldedMatches = folded.get(name.toLowerCase()) ?? [];
    return foldedMatches.length === 1 ? foldedMatches[0] : null;
  };
}

function analyze(source) {
  const resolveSection = sectionResolver(source.sections);
  const duplicates = new Map();
  for (const section of source.sections) {
    const key = section.name.toLowerCase();
    duplicates.set(key, (duplicates.get(key) ?? 0) + 1);
  }

  const candidates = [];
  for (const [registryName, registryKind] of Object.entries(REGISTRIES)) {
    const registry = resolveSection(registryName);
    for (const internalId of registryIds(registry)) {
      const section = resolveSection(internalId);
      const props = properties(section);
      const primaryId = props.get("primary") ?? null;
      const secondaryId = props.get("secondary") ?? null;
      const primary = primaryId ? properties(resolveSection(primaryId)) : new Map();
      candidates.push({
        internalId,
        registryKind,
        hasSection: Boolean(section),
        owner: props.get("owner") ?? null,
        name: props.get("name") ?? null,
        uiName: props.get("uiname") ?? null,
        cost: props.get("cost") ?? null,
        techLevel: props.get("techlevel") ?? null,
        prerequisite: props.get("prerequisite") ?? null,
        passengers: props.get("passengers") ?? null,
        turret: props.get("turret") ?? null,
        naval: truthy(props.get("naval")),
        consideredAircraft: truthy(props.get("consideredaircraft")),
        primaryId,
        secondaryId,
        primaryRange: primary.get("range") ?? null,
        primaryDamage: primary.get("damage") ?? null,
        primaryRof: primary.get("rof") ?? null,
        primaryBurst: primary.get("burst") ?? null,
        foundation: props.get("foundation") ?? null,
        immuneToPsionics: props.get("immunetopsionics") ?? null,
      });
    }
  }

  const count = (predicate) => candidates.filter(predicate).length;
  const registryCounts = Object.fromEntries(
    Object.values(REGISTRIES).map((kind) => [kind, count((item) => item.registryKind === kind)]),
  );
  const passengerValues = Object.fromEntries(
    [...new Set(candidates.map(({ passengers }) => passengers ?? "<missing>"))]
      .sort((a, b) => a.localeCompare(b, "en"))
      .map((value) => [value, count((item) => (item.passengers ?? "<missing>") === value)]),
  );

  return {
    fileName: source.fileName,
    sha256: source.sha256,
    sections: source.sectionCount,
    properties: source.propertyCount,
    duplicateSectionNames: [...duplicates.values()].filter((count) => count > 1).length,
    candidates: candidates.length,
    uniqueCandidateIds: new Set(candidates.map(({ internalId }) => internalId.toLowerCase())).size,
    registryCounts,
    coverage: {
      hasSection: count((item) => item.hasSection),
      owner: count((item) => item.owner !== null),
      displayName: count((item) => item.name !== null || item.uiName !== null),
      cost: count((item) => item.cost !== null),
      techLevel: count((item) => item.techLevel !== null),
      prerequisite: count((item) => item.prerequisite !== null),
      passengers: count((item) => item.passengers !== null),
      turret: count((item) => item.turret !== null),
      primaryWeapon: count((item) => item.primaryId !== null),
      primaryWeaponResolved: count(
        (item) => item.primaryId !== null && (item.primaryRange !== null || item.primaryDamage !== null),
      ),
      foundation: count((item) => item.foundation !== null),
      immuneToPsionics: count((item) => item.immuneToPsionics !== null),
    },
    passengerValues,
    unresolvedRegisteredIds: candidates
      .filter(({ hasSection }) => !hasSection)
      .map(({ internalId, registryKind }) => ({ internalId, registryKind })),
  };
}

const input = process.argv[2];
if (!input) {
  process.stderr.write(
    "Usage: node scripts/content/analyze-rules-coverage.mjs content/staging/raw-rules.json\n",
  );
  process.exit(1);
}

const parsed = JSON.parse(await readFile(resolve(input), "utf8"));
const report = {
  schemaVersion: 2,
  inputSchemaVersion: parsed.schemaVersion,
  sources: parsed.sources.map(analyze),
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
