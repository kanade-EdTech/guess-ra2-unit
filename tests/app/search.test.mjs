import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { normalizeSearchText, searchUnits } from "../../packages/domain/search.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));

test("original and Yuri's Revenge sources are merged into bilingual candidates", () => {
  assert.equal(content.units.length, 160);
  assert.deepEqual(content.coverage, {
    sourceRecords: 219,
    originalMobileUnits: 71,
    revengeMobileUnits: 99,
    originalSovietBuildings: 18,
    revengeSovietBuildings: 18,
    originalNeutralBuildings: 5,
    revengeNeutralBuildings: 8,
    excludedCivilianMobileRecords: 93,
    mergedUnits: 160,
    sovietFactionCandidates: 79,
  });
  assert(content.units.every(({ nameZhHans, nameEn, versions }) => nameZhHans && nameEn && versions.length > 0));
  assert(content.units.every(({ fields }) => Object.keys(fields).length === 11));
});

test("search normalizes width, spaces and punctuation", () => {
  assert.equal(normalizeSearchText(" Ｙｕｒｉ－Prime "), "yuriprime");
});

test("search matches Chinese, English and internal ID", () => {
  assert.equal(searchUnits(content.units, "尤里复制人")[0].id, "yuri@yr");
  assert.equal(searchUnits(content.units, "grizzly")[0].internalId, "MTNK");
  assert.equal(searchUnits(content.units, "HTNK")[0].internalId, "HTNK");
  assert(searchUnits(content.units, "磁暴线圈").every(({ internalId }) => internalId === "TESLA"));
  assert.equal(searchUnits(content.units, "Soviet Battle Lab")[0].internalId, "NATECH");
});

test("Tesla Trooper is searchable by common Chinese names, English and INI ID", () => {
  for (const query of ["磁暴步兵", "磁爆步兵", "特斯拉步兵", "Shock Trooper", "SHK"]) {
    assert.equal(searchUnits(content.units, query)[0]?.internalId, "SHK", `query=${query}`);
  }
});

test("exact and prefix matches outrank contains matches", () => {
  assert.equal(searchUnits(content.units, "YURI")[0].internalId, "YURI");
  assert(searchUnits(content.units, "tank", 20).length > 1);
});

test("civilian mobile units are not searchable", () => {
  for (const query of ["CIV1", "COW", "CAR", "BUS", "PTRUCK", "CLNT", "DNOA", "CIVP"]) {
    assert(
      searchUnits(content.units, query).every(({ sourceIds }) => !sourceIds.includes(query)),
      `query=${query}`,
    );
  }
});

test("military support units and engineer-capturable neutral buildings remain searchable", () => {
  for (const query of ["HARV", "CMIN", "CDEST", "ENGINEER", "SENGINEER", "科技钻油井", "CAOILD"]) {
    assert(searchUnits(content.units, query).length > 0, `query=${query}`);
  }
});
