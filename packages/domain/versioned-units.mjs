const VERSION_ORDER = new Map([["ra2", 1], ["yr", 2]]);

export const GAME_VERSIONS = {
  ra2: { key: "ra2", labelZhHans: "原版", labelEn: "Red Alert 2" },
  yr: { key: "yr", labelZhHans: "尤复", labelEn: "Yuri's Revenge" },
};

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function fieldSignature(fields) {
  return JSON.stringify(stableValue(fields));
}

function nameKey(unit) {
  return `${unit.baseNameZhHans}\u0000${unit.baseNameEn}`.normalize("NFKC").toLocaleLowerCase("zh-Hans");
}

function mergeAliases(units) {
  return [...new Set(units.flatMap((unit) => [unit.internalId, ...(unit.sourceIds ?? []), ...(unit.aliases ?? [])]).filter(Boolean))];
}

function deduplicateWithinVersion(units) {
  const groups = new Map();
  for (const unit of units) {
    const key = `${unit.version}\u0000${nameKey(unit)}\u0000${fieldSignature(unit.fields)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(unit);
  }
  return [...groups.values()].map((duplicates) => ({
    ...duplicates[0],
    sourceIds: [...new Set(duplicates.flatMap((unit) => unit.sourceIds ?? [unit.internalId]))],
    aliases: mergeAliases(duplicates),
    diagnostics: duplicates.flatMap((unit) => unit.diagnostics ?? []),
  }));
}

function logicalGroups(units) {
  const groups = [];
  for (const unit of units) {
    const matching = groups.filter((group) => group.some((candidate) =>
      candidate.sourceIds.some((internalId) => unit.sourceIds.includes(internalId)),
    ));
    if (matching.length === 0) {
      groups.push([unit]);
      continue;
    }
    const combined = [unit, ...matching.flat()];
    for (const group of matching) groups.splice(groups.indexOf(group), 1);
    groups.push(combined);
  }
  return groups;
}

function withDisplayIdentity(unit, splitByVersion) {
  const version = GAME_VERSIONS[unit.version];
  const suffixZh = splitByVersion ? `（${version.labelZhHans}）` : "";
  const suffixEn = splitByVersion ? ` (${version.labelEn})` : "";
  const representativeId = unit.sourceIds[0];
  return {
    ...unit,
    id: splitByVersion ? `${representativeId.toLocaleLowerCase("en")}@${unit.version}` : representativeId.toLocaleLowerCase("en"),
    internalId: representativeId,
    nameZhHans: `${unit.baseNameZhHans}${suffixZh}`,
    nameEn: `${unit.baseNameEn}${suffixEn}`,
    versions: [version],
    aliases: [...new Set([
      ...unit.aliases,
      unit.baseNameZhHans,
      unit.baseNameEn,
      version.labelZhHans,
      version.labelEn,
      `${unit.baseNameZhHans}${suffixZh}`,
      `${unit.baseNameEn}${suffixEn}`,
    ])],
  };
}

export function mergeVersionedUnits(rawUnits) {
  const deduplicated = deduplicateWithinVersion(rawUnits);
  const output = [];
  for (const group of logicalGroups(deduplicated)) {
    group.sort((left, right) => VERSION_ORDER.get(left.version) - VERSION_ORDER.get(right.version));
    const versions = [...new Set(group.map(({ version }) => version))];
    const sameFields = new Set(group.map(({ fields }) => fieldSignature(fields))).size === 1;
    const sameNames = new Set(group.map(nameKey)).size === 1;
    const onePerVersion = group.length === versions.length;
    if (versions.length > 1 && sameFields && sameNames && onePerVersion) {
      const merged = group.find(({ version }) => version === "yr") ?? group[0];
      output.push({
        ...withDisplayIdentity(merged, false),
        versions: versions.map((version) => GAME_VERSIONS[version]),
        sourceIds: [...new Set(group.flatMap(({ sourceIds }) => sourceIds))],
        aliases: mergeAliases(group),
        diagnostics: group.flatMap(({ diagnostics }) => diagnostics ?? []),
      });
      continue;
    }
    const splitByVersion = versions.length > 1;
    output.push(...group.map((unit) => withDisplayIdentity(unit, splitByVersion)));
  }
  return output.sort((left, right) => left.nameZhHans.localeCompare(right.nameZhHans, "zh-Hans")
    || left.id.localeCompare(right.id, "en"));
}
