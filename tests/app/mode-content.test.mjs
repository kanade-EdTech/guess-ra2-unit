import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { GAME_MODE_KEYS, GAME_MODES } from "../../packages/domain/game-modes.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));

function hasSourceId(mode, sourceId) {
  return mode.units.some(({ sourceIds }) => sourceIds.includes(sourceId));
}

test("schema v4 contains isolated RA2 and Yuri's Revenge snapshots", () => {
  assert.equal(content.schemaVersion, 4);
  assert.deepEqual(Object.keys(content.modes), GAME_MODE_KEYS);
  assert.deepEqual(content.modes.ra2.coverage, {
    sourceRecords: 94,
    mobileUnits: 71,
    sovietBuildings: 18,
    neutralBuildings: 5,
    excludedCivilianMobileRecords: 37,
    blockedObjects: 1,
    mergedUnits: 94,
    sovietFactionCandidates: 57,
  });
  assert.deepEqual(content.modes.yr.coverage, {
    sourceRecords: 125,
    mobileUnits: 99,
    sovietBuildings: 18,
    neutralBuildings: 8,
    excludedCivilianMobileRecords: 56,
    blockedObjects: 2,
    mergedUnits: 125,
    sovietFactionCandidates: 52,
  });
});

test("each snapshot uses only its contracted source and version", () => {
  for (const modeKey of GAME_MODE_KEYS) {
    const mode = content.modes[modeKey];
    assert.equal(mode.key, modeKey);
    assert.equal(mode.sourceFile, GAME_MODES[modeKey].sourceFile);
    assert(mode.contentVersion.endsWith(`:${modeKey}`));
    assert(mode.units.every(({ versions }) =>
      versions.length === 1 && versions[0].key === modeKey));
    assert(mode.units.every(({ fields }) => Object.keys(fields).length === 11));
    assert(mode.units.every(({ nameZhHans }) => !/[（](原版|尤复)[）]$/.test(nameZhHans)));
    assert(mode.blockedObjects.every(({ mode: blockedMode }) => blockedMode === modeKey));
    assert(mode.excludedObjects.every(({ mode: excludedMode }) => excludedMode === modeKey));
  }
});

test("shared IDs remain independent while Yuri's Revenge-only units stay isolated", () => {
  assert.equal(hasSourceId(content.modes.ra2, "SHK"), true);
  assert.equal(hasSourceId(content.modes.yr, "SHK"), true);
  assert.equal(hasSourceId(content.modes.ra2, "VIRUS"), false);
  assert.equal(hasSourceId(content.modes.yr, "VIRUS"), true);
  assert.equal(content.modes.ra2.units.find(({ sourceIds }) => sourceIds.includes("SHK")).id, "shk");
  assert.equal(content.modes.yr.units.find(({ sourceIds }) => sourceIds.includes("SHK")).id, "shk");
});

test("mode snapshots declare explicit preview answers without changing release approval", () => {
  const ra2Answer = content.modes.ra2.units.find(({ id }) => id === content.modes.ra2.answerId);
  const yrAnswer = content.modes.yr.units.find(({ id }) => id === content.modes.yr.answerId);
  assert(ra2Answer.sourceIds.includes("SHK"));
  assert.equal(content.modes.ra2.answerPolicy, "internal-preview-only");
  assert.equal(ra2Answer.reviewStatus, "machine-preview-guess-only");
  assert(yrAnswer.sourceIds.includes("YURI"));
  assert.equal(content.modes.yr.answerPolicy, "human-approved-answer");
  assert.equal(yrAnswer.reviewStatus, "human-approved-answer");
});

test("snapshot exposes no legacy mixed-mode compatibility collection", () => {
  for (const legacyKey of ["units", "answerId", "coverage", "blockedObjects", "excludedObjects"]) {
    assert.equal(Object.hasOwn(content, legacyKey), false, legacyKey);
  }
});
