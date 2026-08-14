import { createDerivationContext, deriveAllFields, lowerKeyProperties } from "./derive-unit-fields.mjs";

const SOVIET_CONSTRUCTION_YARD = "NACNST";
const SOVIET_PREREQUISITE_GROUPS = new Map([
  ["POWER", ["NAPOWR", "NANRCT"]],
  ["FACTORY", ["NAWEAP"]],
  ["BARRACKS", ["NAHAND"]],
  ["RADAR", ["NARADR"]],
  ["TECH", ["NATECH"]],
  ["PROC", ["NAREFN"]],
  ["PROCALT", ["NAREFN"]],
]);

function value(properties, name) {
  return properties.values.get(name.toLowerCase()) ?? null;
}

function truthy(input) {
  return /^(yes|true|1)$/i.test(input ?? "");
}

function csv(input) {
  return String(input ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function integer(input) {
  if (!/^-?\d+$/.test(String(input ?? "").trim())) return null;
  return Number(input);
}

function exactSections(source) {
  const sections = new Map();
  for (const section of source.sections) {
    if (!sections.has(section.name)) sections.set(section.name, []);
    sections.get(section.name).push(section);
  }
  return sections;
}

function registryEntries(source, registryName) {
  const sections = exactSections(source);
  const registry = sections.get(registryName) ?? [];
  if (registry.length !== 1) throw new Error(`Expected one [${registryName}] registry, found ${registry.length}`);
  return registry[0].properties.map((property) => ({
    internalId: property.value,
    registryOrder: Number(property.name),
    registrySourceLine: property.sourceLine,
    sections: sections.get(property.value) ?? [],
  }));
}

function prerequisiteSatisfied(token, available) {
  if (available.has(token)) return true;
  return (SOVIET_PREREQUISITE_GROUPS.get(token) ?? []).some((internalId) => available.has(internalId));
}

export function discoverSovietBuildings(source) {
  const entries = registryEntries(source, "BuildingTypes");
  const available = new Set([SOVIET_CONSTRUCTION_YARD]);
  let changed = true;

  while (changed) {
    changed = false;
    for (const entry of entries) {
      if (available.has(entry.internalId) || entry.sections.length !== 1) continue;
      const properties = lowerKeyProperties(entry.sections[0]);
      const techLevel = integer(value(properties, "TechLevel"));
      const prerequisites = csv(value(properties, "Prerequisite"));
      if (techLevel === null || techLevel < 0 || prerequisites.length === 0) continue;
      if (!prerequisites.every((token) => prerequisiteSatisfied(token, available))) continue;
      available.add(entry.internalId);
      changed = true;
    }
  }

  return entries
    .filter((entry) => available.has(entry.internalId))
    .sort((left, right) => left.registryOrder - right.registryOrder);
}

export function classifyBuilding(section) {
  const properties = lowerKeyProperties(section);
  const hasWeapon = Boolean(value(properties, "Primary") || value(properties, "Secondary"));
  const defensiveStructure = ["IsBaseDefense", "Wall", "Gate"].some((name) => truthy(value(properties, name)));
  const occupiedDefense = truthy(value(properties, "CanBeOccupied")) && truthy(value(properties, "CanOccupyFire"));
  return hasWeapon || defensiveStructure || occupiedDefense ? "defense-building" : "production-building";
}

function replaceField(fields, fieldName, proposedValue, evidence, confidence = "derived", warningCode = null) {
  return fields.map((field) => field.fieldName === fieldName ? {
    ...field,
    proposedValue,
    confidence,
    warningCode,
    rawValue: evidence,
    derivationRule: `ra2yr-preview-building-v1:${fieldName}`,
  } : field);
}

export function deriveSovietBuilding(source, entry) {
  if (entry.sections.length !== 1) throw new Error(`${entry.internalId} does not resolve to exactly one section`);
  const section = entry.sections[0];
  const properties = lowerKeyProperties(section);
  const unitType = classifyBuilding(section);
  let fields = deriveAllFields(createDerivationContext(source, section, "building"));
  fields = replaceField(fields, "factions", ["soviets"], {
    constructionYard: SOVIET_CONSTRUCTION_YARD,
    prerequisite: value(properties, "Prerequisite"),
  });
  fields = replaceField(fields, "unitType", unitType, {
    primary: value(properties, "Primary"),
    secondary: value(properties, "Secondary"),
    isBaseDefense: value(properties, "IsBaseDefense"),
    wall: value(properties, "Wall"),
    gate: value(properties, "Gate"),
    canBeOccupied: value(properties, "CanBeOccupied"),
    canOccupyFire: value(properties, "CanOccupyFire"),
  });
  fields = replaceField(fields, "controlType", "immune", {
    registryKind: "building",
  });

  return {
    internalId: entry.internalId,
    registryKind: "building",
    registryOrder: entry.registryOrder,
    sourceName: value(properties, "Name") || entry.internalId,
    uiName: value(properties, "UIName"),
    fields,
    diagnostics: fields
      .filter((field) => field.warningCode)
      .map(({ fieldName, warningCode }) => ({ fieldName, warningCode })),
  };
}

export function deriveAllSovietBuildings(source) {
  return discoverSovietBuildings(source).map((entry) => deriveSovietBuilding(source, entry));
}

export { SOVIET_CONSTRUCTION_YARD, SOVIET_PREREQUISITE_GROUPS };
