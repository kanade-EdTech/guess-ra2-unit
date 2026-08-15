import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  compareModeUnits,
  evaluateModeGuess,
} from "../../packages/domain/compare.mjs";
import { InvalidGameModeError } from "../../packages/domain/game-modes.mjs";
import {
  ModeContentUnavailableError,
  ModeUnitMismatchError,
} from "../../packages/domain/mode-units.mjs";
import { searchModeUnits } from "../../packages/domain/search.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));
const modeUnit = (mode, id) => content.modes[mode].units.find((unit) => unit.id === id);

test("mode-aware search finds bilingual names and INI IDs within each selected mode", () => {
  const cases = [
    ["ra2", "磁暴步兵", "shk"],
    ["ra2", "Tesla Trooper", "shk"],
    ["ra2", "SHK", "shk"],
    ["yr", "磁暴步兵", "shk"],
    ["yr", "Tesla Trooper", "shk"],
    ["yr", "SHK", "shk"],
  ];
  for (const [mode, query, expectedId] of cases) {
    assert.equal(searchModeUnits(mode, content.modes[mode].units, query)[0]?.id, expectedId, `${mode}:${query}`);
  }
  assert.deepEqual(searchModeUnits("ra2", content.modes.ra2.units, "VIRUS"), []);
  assert.equal(searchModeUnits("yr", content.modes.yr.units, "VIRUS")[0]?.internalId, "VIRUS");
});

test("representative playable units remain searchable while civilians stay excluded", () => {
  for (const mode of ["ra2", "yr"]) {
    assert.equal(searchModeUnits(mode, content.modes[mode].units, "YURI")[0]?.id, "yuri");
    assert.equal(searchModeUnits(mode, content.modes[mode].units, "科技机场")[0]?.id, "caairp");
    assert.equal(modeUnit(mode, "caairp").fields.unitType, "neutral-building");
    for (const civilianId of ["CIV1", "CIV2", "COW", "BUS"]) {
      assert.equal(
        content.modes[mode].units.some(({ sourceIds }) => sourceIds.includes(civilianId)),
        false,
        `${mode}:${civilianId}`,
      );
    }
  }
});

test("mode-aware domain functions require an explicit valid mode", () => {
  assert.throws(
    () => searchModeUnits(undefined, content.modes.ra2.units, "SHK"),
    (error) => error instanceof InvalidGameModeError && error.code === "invalid_mode",
  );
  assert.throws(
    () => evaluateModeGuess(content, "mixed", "shk"),
    (error) => error instanceof InvalidGameModeError && error.code === "invalid_mode",
  );
});

test("cross-mode units cannot be searched or compared", () => {
  const ra2Shk = modeUnit("ra2", "shk");
  const yrShk = modeUnit("yr", "shk");
  assert.throws(
    () => searchModeUnits("ra2", [ra2Shk, yrShk], "SHK"),
    (error) => error instanceof ModeUnitMismatchError && error.code === "unit_not_found",
  );
  assert.throws(
    () => compareModeUnits("ra2", ra2Shk, yrShk),
    (error) => error instanceof ModeUnitMismatchError && error.code === "unit_not_found",
  );
});

test("mode-aware guesses resolve only within the selected snapshot", () => {
  const solvedRa2 = evaluateModeGuess(content, "ra2", content.modes.ra2.answerId, 2);
  assert.equal(solvedRa2.solved, true);
  assert.equal(solvedRa2.guess.versionZhHans, "原版");

  const solvedYr = evaluateModeGuess(content, "yr", content.modes.yr.answerId, 2);
  assert.equal(solvedYr.solved, true);
  assert.equal(solvedYr.guess.versionZhHans, "尤复");

  assert.throws(
    () => evaluateModeGuess(content, "ra2", "virus"),
    (error) => error instanceof ModeUnitMismatchError && error.code === "unit_not_found",
  );
});

test("malformed mode snapshots fail closed", () => {
  const malformed = structuredClone(content);
  malformed.modes.ra2.units = [modeUnit("yr", "shk")];
  assert.throws(
    () => evaluateModeGuess(malformed, "ra2", "shk"),
    (error) => error instanceof ModeContentUnavailableError && error.code === "content_unavailable",
  );
});
