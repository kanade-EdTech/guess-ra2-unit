import { createDerivationContext, deriveAllFields, lowerKeyProperties } from "./derive-unit-fields.mjs";
import { civilianMobileReason } from "./content-eligibility.mjs";

const MOBILE_REGISTRIES = new Map([
  ["InfantryTypes", "infantry"],
  ["VehicleTypes", "vehicle"],
  ["AircraftTypes", "aircraft"],
]);

function sectionIndexes(source) {
  const exact = new Map();
  const folded = new Map();
  for (const section of source.sections) {
    if (!exact.has(section.name)) exact.set(section.name, []);
    exact.get(section.name).push(section);
    const foldedName = section.name.toLocaleLowerCase("en");
    if (!folded.has(foldedName)) folded.set(foldedName, []);
    folded.get(foldedName).push(section);
  }
  return { exact, folded };
}

function resolveSection(indexes, internalId) {
  const exact = indexes.exact.get(internalId) ?? [];
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const folded = indexes.folded.get(internalId.toLocaleLowerCase("en")) ?? [];
  return folded.length === 1 ? folded[0] : null;
}

export function deriveRegisteredMobileUnits(source) {
  const indexes = sectionIndexes(source);
  const units = [];
  const blocked = [];
  const excluded = [];
  const seen = new Set();

  for (const [registryName, registryKind] of MOBILE_REGISTRIES) {
    const registry = indexes.exact.get(registryName) ?? [];
    if (registry.length !== 1) throw new Error(`${source.fileName}: expected one [${registryName}] registry`);
    const entries = registry[0].properties
      .filter(({ name }) => /^\d+$/.test(name))
      .sort((left, right) => Number(left.name) - Number(right.name));

    for (const entry of entries) {
      const internalId = entry.value.trim();
      const normalizedId = internalId.toLocaleUpperCase("en");
      if (seen.has(normalizedId)) {
        blocked.push({ internalId, registryKind, reason: "duplicate-registry-id" });
        continue;
      }
      seen.add(normalizedId);
      const section = resolveSection(indexes, internalId);
      if (!section) {
        blocked.push({ internalId, registryKind, reason: "missing-or-ambiguous-section" });
        continue;
      }
      const exclusionReason = civilianMobileReason(section, internalId);
      if (exclusionReason) {
        excluded.push({ internalId, registryKind, reason: exclusionReason });
        continue;
      }
      const properties = lowerKeyProperties(section);
      const fields = deriveAllFields(createDerivationContext(source, section, registryKind));
      units.push({
        internalId,
        registryKind,
        registryOrder: Number(entry.name),
        sourceName: properties.values.get("name") ?? internalId,
        uiName: properties.values.get("uiname") ?? null,
        fields,
        diagnostics: fields
          .filter(({ warningCode }) => warningCode)
          .map(({ fieldName, warningCode }) => ({ fieldName, warningCode })),
      });
    }
  }
  return { units, blocked, excluded };
}

export { MOBILE_REGISTRIES };
