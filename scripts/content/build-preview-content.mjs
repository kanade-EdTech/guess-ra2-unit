#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { GAME_MODE_KEYS, requireGameMode } from "../../packages/domain/game-modes.mjs";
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
const PREVIEW_ANSWER_SOURCE_IDS = Object.freeze({ ra2: "SHK", yr: "YURI" });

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

function buildModeRawUnits(mode, mobile, buildings, neutralBuildings) {
  return [
    ...mobile.units.map((unit) => toRawVersionedUnit(unit, mode, "mobile")),
    ...buildings.map((unit) => toRawVersionedUnit(unit, mode, "soviet-building")),
    ...neutralBuildings.map((unit) => toRawVersionedUnit(unit, mode, "neutral-building")),
  ];
}

function buildModeSnapshot(mode, contentVersion, rawUnits, mobile, buildings, neutralBuildings) {
  const definition = requireGameMode(mode);
  const units = mergeVersionedUnits(rawUnits);
  const answerSourceId = PREVIEW_ANSWER_SOURCE_IDS[mode];
  const answer = units.find(({ sourceIds }) => sourceIds.includes(answerSourceId));
  if (!answer) throw new Error(`${mode}: preview answer ${answerSourceId} was not generated`);
  if (rawUnits.some(({ version }) => version !== mode)) {
    throw new Error(`${mode}: cross-mode source record detected`);
  }
  if (units.some(({ versions }) => versions.length !== 1 || versions[0].key !== mode)) {
    throw new Error(`${mode}: cross-mode merged unit detected`);
  }

  const blockedObjects = mobile.blocked.map((item) => ({ ...item, mode }));
  const excludedObjects = mobile.excluded.map((item) => ({ ...item, mode }));
  const sovietUnits = units.filter(({ fields }) => fields.factions?.includes("soviets"));
  return {
    key: definition.key,
    labelZhHans: definition.labelZhHans,
    labelEn: definition.labelEn,
    sourceFile: definition.sourceFile,
    contentVersion: `${contentVersion}:${mode}`,
    rulesetVersion: mode === "ra2" ? 1 : 2,
    answerId: answer.id,
    answerPolicy: answer.reviewStatus === "human-approved-answer"
      ? "human-approved-answer"
      : "internal-preview-only",
    warning: `内部预览：${definition.labelZhHans}题库只使用 ${definition.sourceFile}；共 ${units.length} 个可搜索候选。`,
    coverage: {
      sourceRecords: rawUnits.length,
      mobileUnits: mobile.units.length,
      sovietBuildings: buildings.length,
      neutralBuildings: neutralBuildings.length,
      excludedCivilianMobileRecords: excludedObjects.length,
      blockedObjects: blockedObjects.length,
      mergedUnits: units.length,
      sovietFactionCandidates: sovietUnits.length,
    },
    blockedObjects,
    excludedObjects,
    units,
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

const rawUnitsByMode = {
  ra2: buildModeRawUnits("ra2", originalMobile, originalBuildings, originalNeutralBuildings),
  yr: buildModeRawUnits("yr", revengeMobile, revengeBuildings, revengeNeutralBuildings),
};
const modeInputs = {
  ra2: [originalMobile, originalBuildings, originalNeutralBuildings],
  yr: [revengeMobile, revengeBuildings, revengeNeutralBuildings],
};
const modes = Object.fromEntries(GAME_MODE_KEYS.map((mode) => [
  mode,
  buildModeSnapshot(mode, review.contentVersion, rawUnitsByMode[mode], ...modeInputs[mode]),
]));

const output = {
  schemaVersion: 4,
  productVersion: "0.5.0-preview",
  contentVersion: review.contentVersion,
  modes,
};

await mkdir(dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, `${JSON.stringify(output, null, 2)}\n`, "utf8");
process.stdout.write(
  `preview content: ra2=${modes.ra2.units.length} units, yr=${modes.yr.units.length} units\n`,
);
