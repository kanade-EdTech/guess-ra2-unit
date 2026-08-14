import assert from "node:assert/strict";
import test from "node:test";
import { mergeVersionedUnits } from "../../packages/domain/versioned-units.mjs";

function unit(version, internalId, nameZhHans, nameEn, cost) {
  return {
    version,
    internalId,
    sourceIds: [internalId],
    baseNameZhHans: nameZhHans,
    baseNameEn: nameEn,
    aliases: [internalId],
    diagnostics: [],
    fields: { cost },
  };
}

test("same identity, names and fields merge across versions", () => {
  const merged = mergeVersionedUnits([
    unit("ra2", "SHK", "磁暴步兵", "Shock Trooper", 500),
    unit("yr", "SHK", "磁暴步兵", "Shock Trooper", 500),
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].nameZhHans, "磁暴步兵");
  assert.deepEqual(merged[0].versions.map(({ key }) => key), ["ra2", "yr"]);
});

test("same identity with different fields stays split and gains version suffixes", () => {
  const split = mergeVersionedUnits([
    unit("ra2", "TESLA", "磁暴线圈", "Tesla Coil", 1200),
    unit("yr", "TESLA", "磁暴线圈", "Tesla Coil", 1500),
  ]);
  assert.equal(split.length, 2);
  assert(split.some(({ nameZhHans }) => nameZhHans === "磁暴线圈（原版）"));
  assert(split.some(({ nameZhHans }) => nameZhHans === "磁暴线圈（尤复）"));
});

test("same-version duplicate names and fields merge while retaining source IDs", () => {
  const merged = mergeVersionedUnits([
    unit("yr", "PICK", "皮卡车", "Pickup Truck", 0),
    unit("yr", "PTRUCK", "皮卡车", "Pickup Truck", 0),
  ]);
  assert.equal(merged.length, 1);
  assert.deepEqual(merged[0].sourceIds.sort(), ["PICK", "PTRUCK"]);
});
