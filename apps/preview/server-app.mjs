import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { evaluateModeGuess } from "../../packages/domain/compare.mjs";
import { InvalidGameModeError, requireGameMode } from "../../packages/domain/game-modes.mjs";
import {
  ModeContentUnavailableError,
  ModeUnitMismatchError,
  requireModeSnapshot,
} from "../../packages/domain/mode-units.mjs";

const MAX_JSON_BODY_BYTES = 16 * 1024;
const DEFAULT_PUBLIC_DIR = resolve("apps/preview/public");
const MIME_TYPES = new Map([
  [".html", "text/html; charset=utf-8"], [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);
const DEFAULT_MODULE_FILES = new Map([
  ["/search.js", resolve("packages/domain/search.mjs")],
  ["/game-modes.mjs", resolve("packages/domain/game-modes.mjs")],
  ["/mode-units.mjs", resolve("packages/domain/mode-units.mjs")],
]);

class InvalidRequestError extends Error {
  constructor() {
    super("Invalid request");
    this.name = "InvalidRequestError";
    this.code = "invalid_request";
  }
}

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

function sendApiError(response, error, logger) {
  if (error instanceof InvalidRequestError) {
    sendJson(response, 400, { error: "invalid_request" });
    return;
  }
  if (error instanceof InvalidGameModeError) {
    sendJson(response, 400, { error: "invalid_mode" });
    return;
  }
  if (error instanceof ModeUnitMismatchError) {
    sendJson(response, 404, { error: "unit_not_found" });
    return;
  }
  if (error instanceof ModeContentUnavailableError) {
    sendJson(response, 409, { error: "content_unavailable" });
    return;
  }
  const message = error instanceof Error ? `${error.name}: ${error.message}` : "Unknown error";
  logger?.write?.(`[preview] ${message}\n`);
  sendJson(response, 500, { error: "internal_error" });
}

async function readJson(request) {
  const contentType = request.headers["content-type"];
  if (typeof contentType !== "string" || contentType.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    throw new InvalidRequestError();
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_JSON_BODY_BYTES) throw new InvalidRequestError();
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new InvalidRequestError();
  }
}

function requireRequestMode(value) {
  return requireGameMode(value).key;
}

function puzzleModeFromUrl(url) {
  const values = url.searchParams.getAll("mode");
  return requireRequestMode(values.length === 1 ? values[0] : undefined);
}

function validateGuessBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new InvalidRequestError();
  const mode = requireRequestMode(body.mode);
  if (typeof body.unitId !== "string" || !body.unitId || body.unitId.length > 128) {
    throw new InvalidRequestError();
  }
  const incorrectGuessCount = body.incorrectGuessCount ?? 0;
  if (!Number.isInteger(incorrectGuessCount) || incorrectGuessCount < 0) {
    throw new InvalidRequestError();
  }
  return { mode, unitId: body.unitId, incorrectGuessCount };
}

function publicPuzzle(content, snapshot) {
  return {
    mode: snapshot.key,
    modeLabelZhHans: snapshot.labelZhHans,
    modeLabelEn: snapshot.labelEn,
    productVersion: content.productVersion,
    contentVersion: snapshot.contentVersion,
    rulesetVersion: snapshot.rulesetVersion,
    warning: snapshot.warning,
    coverage: snapshot.coverage,
    units: snapshot.units.map(({
      id, internalId, sourceIds, nameZhHans, nameEn, aliases, versions, contentGroup,
    }) => ({
      id, internalId, sourceIds, nameZhHans, nameEn, aliases, versions, contentGroup,
    })),
    blockedObjects: snapshot.blockedObjects,
  };
}

async function serveStatic(requestPath, response, publicDir, moduleFiles) {
  if (moduleFiles.has(requestPath)) {
    response.writeHead(200, {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "no-cache",
      "x-content-type-options": "nosniff",
    });
    createReadStream(moduleFiles.get(requestPath)).pipe(response);
    return true;
  }
  const relativePath = requestPath === "/" ? "index.html" : requestPath.slice(1);
  const filePath = normalize(join(publicDir, relativePath));
  if (filePath !== publicDir && !filePath.startsWith(`${publicDir}${sep}`)) return false;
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

export function createPreviewServer({
  content,
  publicDir = DEFAULT_PUBLIC_DIR,
  moduleFiles = DEFAULT_MODULE_FILES,
  logger = process.stderr,
}) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "GET" && url.pathname === "/api/preview/puzzle") {
        const mode = puzzleModeFromUrl(url);
        const snapshot = requireModeSnapshot(content, mode);
        sendJson(response, 200, publicPuzzle(content, snapshot));
        return;
      }
      if (request.method === "POST" && url.pathname === "/api/preview/guess") {
        const { mode, unitId, incorrectGuessCount } = validateGuessBody(await readJson(request));
        sendJson(response, 200, evaluateModeGuess(content, mode, unitId, incorrectGuessCount));
        return;
      }
      if (request.method === "GET" && await serveStatic(url.pathname, response, publicDir, moduleFiles)) return;
      sendJson(response, 404, { error: "not_found" });
    } catch (error) {
      sendApiError(response, error, logger);
    }
  });
}
