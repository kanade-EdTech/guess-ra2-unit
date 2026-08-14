import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { compareUnits, evaluateGuess } from "../../packages/domain/compare.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));
const unit = (id) => content.units.find((candidate) => candidate.id === id);

test("YURI is the only approved preview answer", () => {
  assert.equal(content.units.length, 160);
  assert.equal(content.answerId, "yuri@yr");
  assert.equal(unit("yuri@yr").reviewStatus, "human-approved-answer");
  assert.equal(content.units.filter(({ reviewStatus }) => reviewStatus === "human-approved-answer").length, 1);
});

test("Soviet buildings can be guessed while missing art footprints remain explicit", () => {
  const tesla = unit("tesla@yr");
  assert.equal(tesla.fields.unitType, "defense-building");
  assert.deepEqual(tesla.fields.factions, ["soviets"]);
  assert.equal(tesla.fields.footprint, null);
  assert(tesla.diagnostics.some(({ warningCode }) => warningCode === "ART_FOUNDATION_REQUIRED"));
  assert.equal(evaluateGuess(content, "tesla@yr", 0).guess.id, "tesla@yr");
});

test("numeric and tech feedback directions describe the answer", () => {
  const feedback = Object.fromEntries(compareUnits(unit("yuri@yr"), unit("e1")).map((item) => [item.field, item]));
  assert.equal(feedback.cost.direction, "higher");
  assert.equal(feedback.techTier.direction, "higher");
  assert.equal(feedback.dps.direction, null);
});

test("weapon hint unlocks after two wrong guesses", () => {
  assert.equal(evaluateGuess(content, "e1", 0).unlockedHint, null);
  assert.deepEqual(evaluateGuess(content, "e2", 1).unlockedHint, {
    type: "weapons",
    primary: "MindControl",
    deployed: "PsiWave",
  });
});

test("correct guess completes the preview", () => {
  const result = evaluateGuess(content, "yuri@yr", 2);
  assert.equal(result.solved, true);
  assert(result.feedback.every(({ state }) => state === "exact"));
});
