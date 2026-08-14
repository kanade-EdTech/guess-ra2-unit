#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { mergeVersionedUnits } from "../../packages/domain/versioned-units.mjs";
import { deriveRegisteredMobileUnits } from "./derive-mobile-preview.mjs";
import { deriveEngineerCapturableNeutralBuildings } from "./derive-neutral-buildings.mjs";
import { deriveAllSovietBuildings } from "./derive-soviet-buildings.mjs";
import { chineseName, searchAliases } from "./unit-names-zh-hans.mjs";

const REVIEW_INPUT = resolve("content/staging/yuri-mobile-review-v2.json");
const RULES_INPUT = resolve("content/staging/raw-rules.json");
const OUTPUT = resolve("apps/preview/data/preview-units.json");
const EXPECTED_SOURCE_COUNTS = {
  ra2: { mobile: 71, excludedMobile: 37, sovietBuildings: 18, neutralBuildings: 5 },
  yr: { mobile: 99, excludedMobile: 56, sovietBuildings: 18, neutralBuildings: 8 },
};

function fieldsObject(fields) {
  return Object.fromEntries(fields.map((field) => [field.fieldName, field.proposedValue]));
}

function toRawVersionedUnit(candidate, version, contentGroup) {
  const baseNameZhHans = chineseName(candidate.internalId, version);
  if (!baseNameZhHans) throw new Error(`Missing Chinese name: ${candidate.internalId}@${version}`);
  const baseNameEn = candidate.sourceName || candidate.internalId;
  return {
    version,
    internalId: candidate.internalId,
    sourceIds: [candidate.internalId],
    baseNameZhHans,
    baseNameEn,
    aliases: [...new Set([
      candidate.internalId,
      candidate.sourceName,
      candidate.uiName,
      baseNameZhHans,
      ...searchAliases(candidate.internalId),
    ].filter(Boolean))],
    reviewStatus: candidate.internalId === "YURI" && version === "yr"
      ? "human-approved-answer"
      : "machine-preview-guess-only",
    contentGroup,
    diagnostics: candidate.diagnostics ?? [],
    fields: fieldsObject(candidate.fields),
  };
}

const [review, rawRules] = await Promise.all([
  readFile(REVIEW_INPUT, "utf8").then(JSON.parse),
  readFile(RULES_INPUT, "utf8").then(JSON.parse),
]);
const originalSource = rawRules.sources.find(({ fileName }) => fileName === "rules.ini");
const revengeSource = rawRules.sources.find(({ fileName }) => fileName === "rulesmd.ini");
if (!originalSource || !revengeSource) throw new Error("Both rules.ini and rulesmd.ini are required");

const originalMobile = deriveRegisteredMobileUnits(originalSource);
const revengeDerivedMobile = deriveRegisteredMobileUnits(revengeSource);
const reviewedMobileById = new Map(review.objects
  .filter(({ fields }) => fields.length === 11)
  .map((candidate) => [candidate.internalId.toLocaleUpperCase("en"), candidate]));
const revengeMobile = {
  ...revengeDerivedMobile,
  units: revengeDerivedMobile.units.map((candidate) => {
    const reviewed = reviewedMobileById.get(candidate.internalId.toLocaleUpperCase("en"));
    return reviewed ? { ...candidate, fields: reviewed.fields } : candidate;
  }),
};
const originalBuildings = deriveAllSovietBuildings(originalSource);
const revengeBuildings = deriveAllSovietBuildings(revengeSource);
const originalNeutralBuildings = deriveEngineerCapturableNeutralBuildings(originalSource);
const revengeNeutralBuildings = deriveEngineerCapturableNeutralBuildings(revengeSource);

for (const [version, mobile, buildings, neutralBuildings] of [
  ["ra2", originalMobile, originalBuildings, originalNeutralBuildings],
  ["yr", revengeMobile, revengeBuildings, revengeNeutralBuildings],
]) {
  const expected = EXPECTED_SOURCE_COUNTS[version];
  if (mobile.units.length !== expected.mobile) {
    throw new Error(`${version}: expected ${expected.mobile} mobile units, found ${mobile.units.length}`);
  }
  if (buildings.length !== expected.sovietBuildings) {
    throw new Error(`${version}: expected ${expected.sovietBuildings} Soviet buildings, found ${buildings.length}`);
  }
  if (mobile.excluded.length !== expected.excludedMobile) {
    throw new Error(`${version}: expected ${expected.excludedMobile} excluded civilian mobile units, found ${mobile.excluded.length}`);
  }
  if (neutralBuildings.length !== expected.neutralBuildings) {
    throw new Error(`${version}: expected ${expected.neutralBuildings} engineer-capturable neutral buildings, found ${neutralBuildings.length}`);
  }
}

const rawUnits = [
  ...originalMobile.units.map((unit) => toRawVersionedUnit(unit, "ra2", "mobile")),
  ...originalBuildings.map((unit) => toRawVersionedUnit(unit, "ra2", "soviet-building")),
  ...originalNeutralBuildings.map((unit) => toRawVersionedUnit(unit, "ra2", "neutral-building")),
  ...revengeMobile.units.map((unit) => toRawVersionedUnit(unit, "yr", "mobile")),
  ...revengeBuildings.map((unit) => toRawVersionedUnit(unit, "yr", "soviet-building")),
  ...revengeNeutralBuildings.map((unit) => toRawVersionedUnit(unit, "yr", "neutral-building")),
];
const units = mergeVersionedUnits(rawUnits);
const answer = units.find(({ sourceIds, versions }) =>
  sourceIds.includes("YURI") && versions.some(({ key }) => key === "yr") && versions.length === 1,
);
if (!answer) throw new Error("Yuri's Revenge YURI answer variant was not generated");
const blockedObjects = [
  ...originalMobile.blocked.map((item) => ({ ...item, version: "ra2" })),
  ...revengeMobile.blocked.map((item) => ({ ...item, version: "yr" })),
];
const excludedObjects = [
  ...originalMobile.excluded.map((item) => ({ ...item, version: "ra2" })),
  ...revengeMobile.excluded.map((item) => ({ ...item, version: "yr" })),
];
const sovietUnits = units.filter(({ fields }) => fields.factions?.includes("soviets"));
const output = {
  schemaVersion: 3,
  productVersion: "0.4.0-preview",
  contentVersion: review.contentVersion,
  rulesetVersion: 2,
  answerId: answer.id,
  warning: `内部预览版：平民移动单位和普通平民建筑已排除；保留 ${originalNeutralBuildings.length + revengeNeutralBuildings.length} 条具有工程师占领证据的两版中立建筑源记录。共 ${units.length} 个可搜索候选。`,
  coverage: {
    sourceRecords: rawUnits.length,
    originalMobileUnits: originalMobile.units.length,
    revengeMobileUnits: revengeMobile.units.length,
    originalSovietBuildings: originalBuildings.length,
    revengeSovietBuildings: revengeBuildings.length,
    originalNeutralBuildings: originalNeutralBuildings.length,
    revengeNeutralBuildings: revengeNeutralBuildings.length,
    excludedCivilianMobileRecords: excludedObjects.length,
    mergedUnits: units.length,
    sovietFactionCandidates: sovietUnits.length,
  },
  blockedObjects,
  excludedObjects,
  units,
};

await mkdir(dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, `${JSON.stringify(output, null, 2)}\n`, "utf8");
process.stdout.write(
  `preview content: ${rawUnits.length} source records -> ${units.length} merged units, answer=${answer.id}\n`,
);
