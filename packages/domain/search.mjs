import { requireGameMode } from "./game-modes.mjs";
import { requireModeUnitCollection } from "./mode-units.mjs";

export function normalizeSearchText(input) {
  return String(input ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("zh-Hans")
    .replace(/[\s\-_.·'’"“”()[\]{}:：/\\]+/g, "")
    .trim();
}

export function buildSearchDocument(unit) {
  return [...new Set([
    unit.nameZhHans,
    unit.nameEn,
    unit.internalId,
    ...(unit.sourceIds ?? []),
    ...(unit.versions ?? []).flatMap(({ labelZhHans, labelEn }) => [labelZhHans, labelEn]),
    ...(unit.aliases ?? []),
  ].filter(Boolean).map(normalizeSearchText))];
}

function searchUnits(units, query, limit = 12) {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return [];
  return units
    .map((unit) => {
      const document = buildSearchDocument(unit);
      const exact = document.some((entry) => entry === normalizedQuery);
      const prefix = document.some((entry) => entry.startsWith(normalizedQuery));
      const contains = document.some((entry) => entry.includes(normalizedQuery));
      const score = exact ? 0 : prefix ? 1 : contains ? 2 : 99;
      return { unit, score };
    })
    .filter(({ score }) => score < 99)
    .sort((left, right) => left.score - right.score
      || left.unit.nameZhHans.localeCompare(right.unit.nameZhHans, "zh-Hans")
      || left.unit.internalId.localeCompare(right.unit.internalId, "en"))
    .slice(0, Math.max(1, limit))
    .map(({ unit }) => unit);
}

export function searchModeUnits(mode, units, query, limit = 12) {
  const gameMode = requireGameMode(mode);
  const modeUnits = requireModeUnitCollection(gameMode.key, units);
  return searchUnits(modeUnits, query, limit);
}
