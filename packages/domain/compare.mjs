export const FIELD_ORDER = [
  "factions", "unitType", "transportCapacity", "turretType", "range",
  "dps", "techTier", "footprint", "controlType", "cost",
];

const TECH_ORDER = new Map([["t1", 1], ["t2-radar", 2], ["t3-lab", 3], ["t4-spy", 4]]);
const DIRECTION_FIELDS = new Set(["transportCapacity", "range", "dps", "cost"]);

function equalValue(answer, guess) {
  if (Array.isArray(answer) && Array.isArray(guess)) {
    return answer.length === guess.length && answer.every((value) => guess.includes(value));
  }
  return answer === guess;
}

function comparableValue(field, value) {
  if (value !== null && value !== undefined) return value;
  return DIRECTION_FIELDS.has(field) || field === "techTier" ? null : value;
}

function direction(field, answer, guess) {
  if (DIRECTION_FIELDS.has(field) && typeof answer === "number" && typeof guess === "number" && answer !== guess) {
    return answer > guess ? "higher" : "lower";
  }
  if (field === "techTier" && TECH_ORDER.has(answer) && TECH_ORDER.has(guess) && answer !== guess) {
    return TECH_ORDER.get(answer) > TECH_ORDER.get(guess) ? "higher" : "lower";
  }
  return null;
}

export function compareUnits(answer, guess) {
  return FIELD_ORDER.map((field) => {
    const answerValue = comparableValue(field, answer.fields[field]);
    const guessValue = comparableValue(field, guess.fields[field]);
    const exact = equalValue(answerValue, guessValue);
    const partial = field === "factions" && !exact
      && Array.isArray(answerValue) && Array.isArray(guessValue)
      && answerValue.some((value) => guessValue.includes(value));
    return {
      field,
      value: guessValue,
      state: exact ? "exact" : partial ? "partial" : "miss",
      direction: exact ? null : direction(field, answerValue, guessValue),
    };
  });
}

export function evaluateGuess(content, unitId, incorrectGuessCount = 0) {
  const answer = content.units.find((unit) => unit.id === content.answerId);
  const guess = content.units.find((unit) => unit.id === unitId);
  if (!answer || !guess) throw new Error("Unknown preview unit");
  const solved = answer.id === guess.id;
  const nextIncorrectCount = solved ? incorrectGuessCount : incorrectGuessCount + 1;
  return {
    guess: {
      id: guess.id,
      nameZhHans: guess.nameZhHans,
      nameEn: guess.nameEn,
      versionZhHans: guess.versions.map(({ labelZhHans }) => labelZhHans).join(" / "),
      versionEn: guess.versions.map(({ labelEn }) => labelEn).join(" / "),
    },
    feedback: compareUnits(answer, guess),
    solved,
    incorrectGuessCount: nextIncorrectCount,
    unlockedHint: !solved && nextIncorrectCount >= 2
      ? { type: "weapons", ...answer.fields.weapons }
      : null,
  };
}
