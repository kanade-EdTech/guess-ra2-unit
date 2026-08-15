import assert from "node:assert/strict";
import test from "node:test";
import {
  GAME_MODE_KEYS,
  GAME_MODES,
  InvalidGameModeError,
  isGameMode,
  requireGameMode,
} from "../../packages/domain/game-modes.mjs";

test("RA2 and Yuri's Revenge are the only frozen game modes", () => {
  assert.deepEqual(GAME_MODE_KEYS, ["ra2", "yr"]);
  assert.deepEqual(Object.keys(GAME_MODES), GAME_MODE_KEYS);
  assert.deepEqual(GAME_MODES.ra2, {
    key: "ra2",
    labelZhHans: "原版",
    labelEn: "Red Alert 2",
    sourceFile: "rules.ini",
  });
  assert.deepEqual(GAME_MODES.yr, {
    key: "yr",
    labelZhHans: "尤复",
    labelEn: "Yuri's Revenge",
    sourceFile: "rulesmd.ini",
  });
});

test("game mode metadata is immutable", () => {
  assert(Object.isFrozen(GAME_MODE_KEYS));
  assert(Object.isFrozen(GAME_MODES));
  assert(Object.isFrozen(GAME_MODES.ra2));
  assert(Object.isFrozen(GAME_MODES.yr));
});

test("mode validation accepts only exact stable keys", () => {
  assert.equal(isGameMode("ra2"), true);
  assert.equal(isGameMode("yr"), true);
  for (const value of [undefined, null, "", "RA2", "YR", "mixed", "原版", 2]) {
    assert.equal(isGameMode(value), false);
  }
});

test("requiring an unknown mode fails explicitly without fallback", () => {
  assert.equal(requireGameMode("ra2"), GAME_MODES.ra2);
  assert.equal(requireGameMode("yr"), GAME_MODES.yr);
  for (const value of [undefined, "", "mixed", "RA2"]) {
    assert.throws(
      () => requireGameMode(value),
      (error) => error instanceof InvalidGameModeError
        && error.code === "invalid_mode"
        && error.value === value,
    );
  }
});
