import { createDerivationContext, deriveAllFields, lowerKeyProperties } from "./derive-unit-fields.mjs";
import { isEngineerCapturableNeutralBuilding } from "./content-eligibility.mjs";

function value(properties, name) {
  return properties.values.get(name.toLowerCase()) ?? null;
}

function exactSections(source) {
  const sections = new Map();
  for (const section of source.sections) {
    if (!sections.has(section.name)) sections.set(section.name, []);
    sections.get(section.name).push(section);
  }
  return sections;
}

function replaceField(fields, fieldName, proposedValue, evidence) {
  return fields.map((field) => field.fieldName === fieldName ? {
    ...field,
    proposedValue,
    confidence: "exact",
    warningCode: null,
    rawValue: evidence,
    derivationRule: `ra2yr-neutral-building-v1:${fieldName}`,
  } : field);
}

export function deriveEngineerCapturableNeutralBuildings(source) {
  const sections = exactSections(source);
  const registries = sections.get("BuildingTypes") ?? [];
  if (registries.length !== 1) throw new Error(`${source.fileName}: expected one [BuildingTypes] registry`);
  const buildings = [];
  for (const entry of registries[0].properties
    .filter(({ name }) => /^\d+$/.test(name))
    .sort((left, right) => Number(left.name) - Number(right.name))) {
    const matches = sections.get(entry.value) ?? [];
    if (matches.length !== 1 || !isEngineerCapturableNeutralBuilding(matches[0])) continue;
    const section = matches[0];
    const properties = lowerKeyProperties(section);
    let fields = deriveAllFields(createDerivationContext(source, section, "building"));
    fields = replaceField(fields, "factions", ["neutral"], {
      owner: value(properties, "Owner"), capturable: value(properties, "Capturable"),
      needsEngineer: value(properties, "NeedsEngineer"),
    });
    fields = replaceField(fields, "unitType", "neutral-building", { registryKind: "building" });
    fields = replaceField(fields, "techTier", null, { acquisition: "engineer-capture" });
    fields = replaceField(fields, "controlType", "immune", { registryKind: "building" });
    buildings.push({
      internalId: entry.value,
      registryKind: "building",
      registryOrder: Number(entry.name),
      sourceName: value(properties, "Name") || entry.value,
      uiName: value(properties, "UIName"),
      fields,
      diagnostics: fields
        .filter(({ warningCode }) => warningCode)
        .map(({ fieldName, warningCode }) => ({ fieldName, warningCode })),
    });
  }
  return buildings;
}
