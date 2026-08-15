import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { createPreviewServer } from "../../apps/preview/server-app.mjs";

const content = JSON.parse(await readFile("apps/preview/data/preview-units.json", "utf8"));
const silentLogger = { write() {} };
let server;
let baseUrl;

async function listen(previewContent = content) {
  const previewServer = createPreviewServer({ content: previewContent, logger: silentLogger });
  await new Promise((resolve, reject) => {
    previewServer.once("error", reject);
    previewServer.listen(0, "127.0.0.1", resolve);
  });
  const address = previewServer.address();
  return {
    server: previewServer,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

async function close(previewServer) {
  await new Promise((resolve, reject) => previewServer.close((error) => error ? reject(error) : resolve()));
}

before(async () => {
  ({ server, baseUrl } = await listen());
});

after(async () => {
  await close(server);
});

test("puzzle API requires exactly one valid mode", async () => {
  for (const path of [
    "/api/preview/puzzle",
    "/api/preview/puzzle?mode=mixed",
    "/api/preview/puzzle?mode=RA2",
    "/api/preview/puzzle?mode=ra2&mode=yr",
  ]) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 400, path);
    assert.deepEqual(await response.json(), { error: "invalid_mode" }, path);
  }
});

test("puzzle API exposes only the selected mode search projection", async () => {
  const ra2Response = await fetch(`${baseUrl}/api/preview/puzzle?mode=ra2`);
  assert.equal(ra2Response.status, 200);
  const ra2 = await ra2Response.json();
  assert.equal(ra2.mode, "ra2");
  assert.equal(ra2.contentVersion, content.modes.ra2.contentVersion);
  assert.equal(ra2.units.length, 94);
  assert(ra2.units.every(({ versions }) => versions.length === 1 && versions[0].key === "ra2"));
  assert(ra2.units.every((unit) => !("fields" in unit)));
  assert(ra2.units.every((unit) => !("reviewStatus" in unit)));
  assert.equal("answerId" in ra2, false);
  assert.equal(ra2.units.some(({ sourceIds }) => sourceIds.includes("VIRUS")), false);

  const yrResponse = await fetch(`${baseUrl}/api/preview/puzzle?mode=yr`);
  assert.equal(yrResponse.status, 200);
  const yr = await yrResponse.json();
  assert.equal(yr.mode, "yr");
  assert.equal(yr.units.length, 125);
  assert(yr.units.every(({ versions }) => versions.length === 1 && versions[0].key === "yr"));
  assert.equal(yr.units.some(({ sourceIds }) => sourceIds.includes("VIRUS")), true);
});

test("browser search module dependencies remain available", async () => {
  for (const path of ["/search.js", "/game-modes.mjs", "/mode-units.mjs"]) {
    const response = await fetch(`${baseUrl}${path}`);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /^text\/javascript/, path);
  }
});

test("guess API requires JSON with a valid mode and unit ID", async () => {
  const cases = [
    [{ unitId: "shk" }, "invalid_mode"],
    [{ mode: "mixed", unitId: "shk" }, "invalid_mode"],
    [{ mode: "ra2", unitId: 1 }, "invalid_request"],
    [{ mode: "ra2", unitId: "shk", incorrectGuessCount: -1 }, "invalid_request"],
  ];
  for (const [body, error] of cases) {
    const response = await fetch(`${baseUrl}/api/preview/guess`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
  }

  const wrongContentType = await fetch(`${baseUrl}/api/preview/guess`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ mode: "ra2", unitId: "shk" }),
  });
  assert.equal(wrongContentType.status, 400);
  assert.deepEqual(await wrongContentType.json(), { error: "invalid_request" });

  const malformedJson = await fetch(`${baseUrl}/api/preview/guess`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });
  assert.equal(malformedJson.status, 400);
  assert.deepEqual(await malformedJson.json(), { error: "invalid_request" });

  const oversizedBody = await fetch(`${baseUrl}/api/preview/guess`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "ra2", unitId: "shk", padding: "x".repeat(17 * 1024) }),
  });
  assert.equal(oversizedBody.status, 400);
  assert.deepEqual(await oversizedBody.json(), { error: "invalid_request" });
});

test("guess API evaluates only units in the selected mode", async () => {
  for (const [mode, expectedLabel] of [["ra2", "原版"], ["yr", "尤复"]]) {
    const valid = await fetch(`${baseUrl}/api/preview/guess`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mode,
        unitId: content.modes[mode].answerId,
        answerId: "virus",
        fields: { cost: 1 },
        unlockedHint: { primary: "forged" },
      }),
    });
    assert.equal(valid.status, 200, mode);
    const result = await valid.json();
    assert.equal(result.solved, true, mode);
    assert.equal(result.guess.versionZhHans, expectedLabel, mode);
  }

  const crossMode = await fetch(`${baseUrl}/api/preview/guess`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "ra2", unitId: "virus" }),
  });
  assert.equal(crossMode.status, 404);
  assert.deepEqual(await crossMode.json(), { error: "unit_not_found" });
});

test("unavailable mode content returns a generic conflict", async () => {
  const unavailableContent = structuredClone(content);
  delete unavailableContent.modes.ra2;
  const unavailable = await listen(unavailableContent);
  try {
    const response = await fetch(`${unavailable.baseUrl}/api/preview/puzzle?mode=ra2`);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "content_unavailable" });
  } finally {
    await close(unavailable.server);
  }
});
