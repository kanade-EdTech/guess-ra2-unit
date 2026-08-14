#!/usr/bin/env node

import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { evaluateGuess } from "../../packages/domain/compare.mjs";

const PORT = Number(process.env.PORT ?? 4173);
const PUBLIC_DIR = resolve("apps/preview/public");
const CONTENT_PATH = resolve("apps/preview/data/preview-units.json");
const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"], [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);
const MODULE_FILES = new Map([["/search.js", resolve("packages/domain/search.mjs")]]);

const content = JSON.parse(await readFile(CONTENT_PATH, "utf8"));

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 16 * 1024) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function serveStatic(requestPath, response) {
  if (MODULE_FILES.has(requestPath)) {
    response.writeHead(200, {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    });
    createReadStream(MODULE_FILES.get(requestPath)).pipe(response);
    return true;
  }
  const relativePath = requestPath === "/" ? "index.html" : requestPath.slice(1);
  const filePath = normalize(join(PUBLIC_DIR, relativePath));
  if (!filePath.startsWith(PUBLIC_DIR)) return false;
  try {
    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) return false;
    response.writeHead(200, {
      "content-type": MIME_TYPES.get(extname(filePath)) ?? "application/octet-stream",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy": "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'",
    });
    createReadStream(filePath).pipe(response);
    return true;
  } catch {
    return false;
  }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (request.method === "GET" && url.pathname === "/api/preview/puzzle") {
      sendJson(response, 200, {
        productVersion: content.productVersion,
        contentVersion: content.contentVersion,
        warning: content.warning,
        coverage: content.coverage,
        units: content.units.map(({
          id, internalId, sourceIds, nameZhHans, nameEn, aliases, versions, reviewStatus, contentGroup,
        }) => ({
          id, internalId, sourceIds, nameZhHans, nameEn, aliases, versions, reviewStatus, contentGroup,
        })),
        blockedObjects: content.blockedObjects,
      });
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/preview/guess") {
      const body = await readJson(request);
      if (typeof body.unitId !== "string" || !Number.isInteger(body.incorrectGuessCount) || body.incorrectGuessCount < 0) {
        sendJson(response, 400, { error: "invalid_request" });
        return;
      }
      sendJson(response, 200, evaluateGuess(content, body.unitId, body.incorrectGuessCount));
      return;
    }
    if (request.method === "GET" && await serveStatic(url.pathname, response)) return;
    sendJson(response, 404, { error: "not_found" });
  } catch (error) {
    sendJson(response, 400, { error: "bad_request", message: error.message });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`红警猜单位预览版：http://127.0.0.1:${PORT}\n`);
});
