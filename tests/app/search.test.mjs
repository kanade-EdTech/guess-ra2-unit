import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { normalizeSearchText, searchModeUnits } from "../../packages/domain/search.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));
const search = (mode, query, limit) => searchModeUnits(mode, content.modes[mode].units, query, limit);

test("mode snapshots contain bilingual eleven-field candidates", () => {
  assert.equal(content.modes.ra2.units.length, 94);
  assert.equal(content.modes.yr.units.length, 125);
  for (const mode of ["ra2", "yr"]) {
    assert(content.modes[mode].units.every(({ nameZhHans, nameEn, versions }) =>
      nameZhHans && nameEn && versions.length === 1 && versions[0].key === mode));
    assert(content.modes[mode].units.every(({ fields }) => Object.keys(fields).length === 11));
  }
});

test("search normalizes width, spaces and punctuation", () => {
  assert.equal(normalizeSearchText(" Ｙｕｒｉ－Prime "), "yuriprime");
});

test("search matches Chinese, English and internal ID inside each mode", () => {
  for (const mode of ["ra2", "yr"]) {
    assert.equal(search(mode, "SHK")[0]?.internalId, "SHK", mode);
    assert(search(mode, "磁暴线圈").every(({ internalId }) => internalId === "TESLA"), mode);
    assert.equal(search(mode, "Soviet Battle Lab")[0]?.internalId, "NATECH", mode);
  }
  assert.deepEqual(search("ra2", "VIRUS"), []);
  assert.equal(search("yr", "VIRUS")[0]?.internalId, "VIRUS");
});

test("Tesla Trooper is searchable by Chinese aliases, English and INI ID", () => {
  for (const mode of ["ra2", "yr"]) {
    for (const query of ["磁暴步兵", "磁爆步兵", "特斯拉步兵", "Shock Trooper", "SHK"]) {
      assert.equal(search(mode, query)[0]?.internalId, "SHK", `${mode}:${query}`);
    }
  }
});

test("exact and prefix matches outrank contains matches", () => {
  for (const mode of ["ra2", "yr"]) {
    assert.equal(search(mode, "YURI")[0]?.internalId, "YURI", mode);
    assert(search(mode, "tank", 20).length > 1, mode);
  }
});

test("civilian mobile units are excluded from both mode searches", () => {
  for (const mode of ["ra2", "yr"]) {
    for (const query of ["CIV1", "COW", "CAR", "BUS", "PTRUCK", "CLNT", "DNOA", "CIVP"]) {
      assert(search(mode, query).every(({ sourceIds }) => !sourceIds.includes(query)), `${mode}:${query}`);
    }
  }
});

test("military support and engineer-capturable neutral buildings remain searchable", () => {
  for (const mode of ["ra2", "yr"]) {
    for (const query of ["HARV", "ENGINEER", "科技钻油井", "CAOILD"]) {
      assert(search(mode, query).length > 0, `${mode}:${query}`);
    }
  }
});
