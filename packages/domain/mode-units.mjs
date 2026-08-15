import { requireGameMode } from "./game-modes.mjs";

export class ModeUnitMismatchError extends Error {
  constructor(mode, unitId = null) {
    super(`Unit ${unitId ?? "unknown"} does not belong to mode ${mode}`);
    this.name = "ModeUnitMismatchError";
    this.code = "unit_not_found";
    this.mode = mode;
    this.unitId = unitId;
  }
}

export class ModeContentUnavailableError extends Error {
  constructor(mode) {
    super(`Content is unavailable for mode ${mode}`);
    this.name = "ModeContentUnavailableError";
    this.code = "content_unavailable";
    this.mode = mode;
  }
}

export function requireModeUnit(mode, unit) {
  const gameMode = requireGameMode(mode);
  const versions = unit?.versions;
  if (!Array.isArray(versions)
    || versions.length !== 1
    || versions[0]?.key !== gameMode.key) {
    throw new ModeUnitMismatchError(gameMode.key, unit?.id ?? null);
  }
  return unit;
}

export function requireModeUnitCollection(mode, units) {
  const gameMode = requireGameMode(mode);
  if (!Array.isArray(units)) throw new ModeUnitMismatchError(gameMode.key);
  units.forEach((unit) => requireModeUnit(gameMode.key, unit));
  return units;
}

export function findModeUnit(mode, units, unitId) {
  const gameMode = requireGameMode(mode);
  const modeUnits = requireModeUnitCollection(gameMode.key, units);
  const unit = modeUnits.find((candidate) => candidate.id === unitId);
  if (!unit) throw new ModeUnitMismatchError(gameMode.key, unitId ?? null);
  return unit;
}

export function requireModeSnapshot(content, mode) {
  const gameMode = requireGameMode(mode);
  const snapshot = content?.modes?.[gameMode.key];
  if (!snapshot
    || snapshot.key !== gameMode.key
    || snapshot.sourceFile !== gameMode.sourceFile
    || !Array.isArray(snapshot.units)) {
    throw new ModeContentUnavailableError(gameMode.key);
  }
  try {
    requireModeUnitCollection(gameMode.key, snapshot.units);
  } catch (error) {
    if (error instanceof ModeUnitMismatchError) {
      throw new ModeContentUnavailableError(gameMode.key);
    }
    throw error;
  }
  return snapshot;
}
