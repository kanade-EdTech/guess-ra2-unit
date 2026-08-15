import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compareModeUnits, evaluateModeGuess } from "../../packages/domain/compare.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));
const unit = (mode, id) => content.modes[mode].units.find((candidate) => candidate.id === id);

test("each mode resolves only its explicit preview answer policy", () => {
  assert.equal(content.modes.ra2.answerId, "shk");
  assert.equal(unit("ra2", "shk").reviewStatus, "machine-preview-guess-only");
  assert.equal(content.modes.yr.answerId, "yuri");
  assert.equal(unit("yr", "yuri").reviewStatus, "human-approved-answer");
});

test("Soviet buildings can be guessed while missing art footprints remain explicit", () => {
  const tesla = unit("yr", "tesla");
  assert.equal(tesla.fields.unitType, "defense-building");
  assert.deepEqual(tesla.fields.factions, ["soviets"]);
  assert.equal(tesla.fields.footprint, null);
  assert(tesla.diagnostics.some(({ warningCode }) => warningCode === "ART_FOUNDATION_REQUIRED"));
  assert.equal(evaluateModeGuess(content, "yr", "tesla", 0).guess.id, "tesla");
});

test("numeric and tech feedback directions describe the answer", () => {
  const feedback = Object.fromEntries(
    compareModeUnits("yr", unit("yr", "yuri"), unit("yr", "e1"))
      .map((item) => [item.field, item]),
  );
  assert.equal(feedback.cost.direction, "higher");
  assert.equal(feedback.techTier.direction, "higher");
  assert.equal(feedback.dps.direction, null);
});

test("weapon hint unlocks after two wrong guesses", () => {
  assert.equal(evaluateModeGuess(content, "yr", "e1", 0).unlockedHint, null);
  assert.deepEqual(evaluateModeGuess(content, "yr", "e2", 1).unlockedHint, {
    type: "weapons",
    primary: "MindControl",
    deployed: "PsiWave",
  });
});

test("both modes can complete their own preview puzzle", () => {
  for (const mode of ["ra2", "yr"]) {
    const result = evaluateModeGuess(content, mode, content.modes[mode].answerId, 2);
    assert.equal(result.solved, true, mode);
    assert(result.feedback.every(({ state }) => state === "exact"), mode);
  }
});
