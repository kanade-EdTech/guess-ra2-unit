export const GAME_MODE_KEYS = Object.freeze(["ra2", "yr"]);

export const GAME_MODES = Object.freeze({
  ra2: Object.freeze({
    key: "ra2",
    labelZhHans: "原版",
    labelEn: "Red Alert 2",
    sourceFile: "rules.ini",
  }),
  yr: Object.freeze({
    key: "yr",
    labelZhHans: "尤复",
    labelEn: "Yuri's Revenge",
    sourceFile: "rulesmd.ini",
  }),
});

export class InvalidGameModeError extends TypeError {
  constructor(value) {
    super(`Invalid game mode: ${JSON.stringify(value)}`);
    this.name = "InvalidGameModeError";
    this.code = "invalid_mode";
    this.value = value;
  }
}

export function isGameMode(value) {
  return typeof value === "string" && Object.hasOwn(GAME_MODES, value);
}

export function requireGameMode(value) {
  if (!isGameMode(value)) throw new InvalidGameModeError(value);
  return GAME_MODES[value];
}
