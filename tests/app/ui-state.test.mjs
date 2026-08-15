import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearModeState,
  clearSelectedMode,
  getInitialModeState,
  isModeStateCompatible,
  isValidMode,
  loadModeState,
  loadSelectedMode,
  saveModeState,
  saveSelectedMode,
} from "../../apps/preview/public/ui-state.js";

// ── 轻量 localStorage 模拟 ─────────────────────────────────────────────────────

function makeMockStorage(initial = {}) {
  const store = { ...initial };
  return {
    getItem(key) { return Object.hasOwn(store, key) ? store[key] : null; },
    setItem(key, value) { store[key] = String(value); },
    removeItem(key) { delete store[key]; },
    _store: store,
  };
}

// ── isValidMode ────────────────────────────────────────────────────────────────

test("isValidMode accepts ra2 and yr", () => {
  assert.equal(isValidMode("ra2"), true);
  assert.equal(isValidMode("yr"), true);
});

test("isValidMode rejects invalid values", () => {
  for (const v of [null, undefined, "", "RA2", "YR", "mixed", 0, true]) {
    assert.equal(isValidMode(v), false, `expected false for ${JSON.stringify(v)}`);
  }
});

// ── getInitialModeState ────────────────────────────────────────────────────────

test("getInitialModeState returns correct defaults", () => {
  const state = getInitialModeState();
  assert.equal(state.contentVersion, null);
  assert.deepEqual(state.guessHistory, []);
  assert.equal(state.attempts, 0);
  assert.equal(state.incorrectGuessCount, 0);
  assert.equal(state.solved, false);
  assert.equal(state.unlockedHint, null);
  assert.equal(state.completedAt, null);
});

// ── isModeStateCompatible ──────────────────────────────────────────────────────

test("isModeStateCompatible returns false for null/non-object state", () => {
  assert.equal(isModeStateCompatible(null, "v1"), false);
  assert.equal(isModeStateCompatible(undefined, "v1"), false);
  assert.equal(isModeStateCompatible("bad", "v1"), false);
});

test("isModeStateCompatible returns true when versions match", () => {
  const state = { ...getInitialModeState(), contentVersion: "abc" };
  assert.equal(isModeStateCompatible(state, "abc"), true);
});

test("isModeStateCompatible returns false when content version changed", () => {
  const state = { ...getInitialModeState(), contentVersion: "old" };
  assert.equal(isModeStateCompatible(state, "new"), false);
});

test("isModeStateCompatible returns true when no contentVersion to compare", () => {
  const state = getInitialModeState();
  assert.equal(isModeStateCompatible(state, null), true);
});

// ── loadSelectedMode / saveSelectedMode / clearSelectedMode ────────────────────

test("loadSelectedMode returns null when storage is empty", () => {
  const storage = makeMockStorage();
  assert.equal(loadSelectedMode(storage), null);
});

test("saveSelectedMode and loadSelectedMode round-trip", () => {
  for (const mode of ["ra2", "yr"]) {
    const storage = makeMockStorage();
    saveSelectedMode(storage, mode);
    assert.equal(loadSelectedMode(storage), mode);
  }
});

test("loadSelectedMode rejects invalid stored values", () => {
  for (const bad of ["mixed", "RA2", "", "null"]) {
    const storage = makeMockStorage({ "guess-ra2-unit:preview:v1:selected-mode": bad });
    assert.equal(loadSelectedMode(storage), null, `expected null for "${bad}"`);
  }
});

test("clearSelectedMode removes the key", () => {
  const storage = makeMockStorage();
  saveSelectedMode(storage, "ra2");
  clearSelectedMode(storage);
  assert.equal(loadSelectedMode(storage), null);
});

// ── loadModeState / saveModeState / clearModeState ────────────────────────────

test("loadModeState returns null when storage is empty", () => {
  const storage = makeMockStorage();
  assert.equal(loadModeState(storage, "ra2"), null);
  assert.equal(loadModeState(storage, "yr"), null);
});

test("saveModeState and loadModeState round-trip full state", () => {
  const storage = makeMockStorage();
  const state = {
    contentVersion: "v42",
    guessHistory: [{ guess: { id: "shk" }, feedback: [] }],
    attempts: 3,
    incorrectGuessCount: 1,
    solved: false,
    unlockedHint: { primary: "Tesla Coil" },
    completedAt: null,
  };
  saveModeState(storage, "ra2", state);
  const loaded = loadModeState(storage, "ra2");
  assert.deepEqual(loaded, state);
});

test("ra2 and yr states are stored independently", () => {
  const storage = makeMockStorage();
  const ra2State = { ...getInitialModeState(), attempts: 5, contentVersion: "ra2-v1" };
  const yrState = { ...getInitialModeState(), attempts: 2, contentVersion: "yr-v1" };
  saveModeState(storage, "ra2", ra2State);
  saveModeState(storage, "yr", yrState);

  const loadedRa2 = loadModeState(storage, "ra2");
  const loadedYr = loadModeState(storage, "yr");
  assert.equal(loadedRa2.attempts, 5);
  assert.equal(loadedYr.attempts, 2);
  assert.equal(loadedRa2.contentVersion, "ra2-v1");
  assert.equal(loadedYr.contentVersion, "yr-v1");
});

test("overwriting ra2 state does not affect yr state", () => {
  const storage = makeMockStorage();
  saveModeState(storage, "ra2", { ...getInitialModeState(), attempts: 1 });
  saveModeState(storage, "yr", { ...getInitialModeState(), attempts: 9 });
  saveModeState(storage, "ra2", { ...getInitialModeState(), attempts: 7 });

  assert.equal(loadModeState(storage, "ra2").attempts, 7);
  assert.equal(loadModeState(storage, "yr").attempts, 9);
});

test("clearModeState removes only the target mode", () => {
  const storage = makeMockStorage();
  saveModeState(storage, "ra2", { ...getInitialModeState(), attempts: 3 });
  saveModeState(storage, "yr", { ...getInitialModeState(), attempts: 6 });
  clearModeState(storage, "ra2");

  assert.equal(loadModeState(storage, "ra2"), null);
  assert.equal(loadModeState(storage, "yr").attempts, 6);
});

test("loadModeState safely handles corrupted JSON", () => {
  const storage = makeMockStorage({
    "guess-ra2-unit:preview:v1:state:ra2": "{ INVALID JSON }",
  });
  assert.equal(loadModeState(storage, "ra2"), null);
});

test("loadModeState safely handles non-object JSON values", () => {
  for (const bad of ["null", "42", '"string"', "[]"]) {
    const storage = makeMockStorage({ "guess-ra2-unit:preview:v1:state:ra2": bad });
    assert.equal(loadModeState(storage, "ra2"), null, `expected null for ${bad}`);
  }
});

test("loadModeState discards malformed history entries before the UI renders them", () => {
  const storage = makeMockStorage({
    "guess-ra2-unit:preview:v1:state:ra2": JSON.stringify({
      guessHistory: [
        null,
        { guess: "not-an-object", feedback: [] },
        { guess: { id: "bad-feedback" }, feedback: [null] },
        { guess: { id: "shk" }, feedback: [] },
      ],
    }),
  });
  const loaded = loadModeState(storage, "ra2");
  assert.deepEqual(loaded.guessHistory, [{ guess: { id: "shk" }, feedback: [] }]);
});

test("loadModeState fills missing fields with defaults", () => {
  const storage = makeMockStorage({
    "guess-ra2-unit:preview:v1:state:yr": JSON.stringify({ solved: true }),
  });
  const loaded = loadModeState(storage, "yr");
  const defaults = getInitialModeState();
  assert.equal(loaded.solved, true);
  assert.equal(loaded.attempts, defaults.attempts);
  assert.equal(loaded.incorrectGuessCount, defaults.incorrectGuessCount);
  assert.deepEqual(loaded.guessHistory, defaults.guessHistory);
});

test("loadModeState removes legacy no-mode key when present", () => {
  const storage = makeMockStorage({
    "guess-ra2-unit:preview:v1:state": JSON.stringify({ attempts: 99 }),
  });
  loadModeState(storage, "ra2");
  assert.equal(storage.getItem("guess-ra2-unit:preview:v1:state"), null);
});

test("loadModeState does not fail when storage.setItem throws", () => {
  // 模拟隐私模式下 storage 读取抛出异常
  const faultyStorage = {
    getItem() { throw new Error("SecurityError"); },
    setItem() {},
    removeItem() {},
  };
  assert.equal(loadModeState(faultyStorage, "ra2"), null);
});
