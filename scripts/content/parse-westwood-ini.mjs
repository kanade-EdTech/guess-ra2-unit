#!/usr/bin/env node

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const SCHEMA_VERSION = 2;
const PARSER_VERSION = "westwood-ini-v2";
const REGISTRY_NAMES = ["InfantryTypes", "VehicleTypes", "AircraftTypes", "BuildingTypes"];

function parseArgs(argv) {
  const options = { encoding: "windows-1252", out: null, files: [] };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--encoding") options.encoding = argv[++index];
    else if (arg === "--out") options.out = argv[++index];
    else if (arg.startsWith("--")) throw new Error(`Unknown option: ${arg}`);
    else options.files.push(arg);
  }

  if (!options.out || options.files.length === 0) {
    throw new Error(
      "Usage: node scripts/content/parse-westwood-ini.mjs " +
        "--encoding windows-1252 --out content/staging/raw-rules.json " +
        "local-data/rules.ini [local-data/rulesmd.ini]",
    );
  }

  return options;
}

function splitPhysicalLines(text) {
  const lines = [];
  let offset = 0;

  while (offset < text.length) {
    const start = offset;
    while (offset < text.length && text[offset] !== "\r" && text[offset] !== "\n") offset += 1;
    const rawText = text.slice(start, offset);
    let lineEnding = "eof";

    if (text[offset] === "\r" && text[offset + 1] === "\n") {
      lineEnding = "crlf";
      offset += 2;
    } else if (text[offset] === "\r") {
      lineEnding = "cr";
      offset += 1;
    } else if (text[offset] === "\n") {
      lineEnding = "lf";
      offset += 1;
    }

    lines.push({ sourceLine: lines.length + 1, rawText, lineEnding });
  }

  return lines;
}

function sectionTrailer(trailer) {
  const trimmed = trailer.trimStart();
  if (!trimmed) return { commentText: null, valid: true };
  if (trimmed.startsWith(";")) return { commentText: trimmed.slice(1), valid: true };
  if (trimmed.startsWith("//")) return { commentText: trimmed.slice(2), valid: true };
  return { commentText: trimmed, valid: false };
}

function normalizePropertyValue(rawValue) {
  const commentOffset = rawValue.indexOf(";");
  if (commentOffset < 0) {
    return { value: rawValue.trim(), commentText: null, normalizationRule: "trim-only" };
  }

  return {
    value: rawValue.slice(0, commentOffset).trim(),
    commentText: rawValue.slice(commentOffset + 1),
    normalizationRule: "semicolon-comment-v1",
  };
}

function addDiagnostic(diagnostics, severity, code, message, context = {}) {
  diagnostics.push({ severity, code, message, ...context });
}

function buildIndexes(sections) {
  const exact = new Map();
  const caseInsensitive = new Map();

  for (const section of sections) {
    if (!exact.has(section.name)) exact.set(section.name, []);
    exact.get(section.name).push(section);
    const folded = section.name.toLowerCase();
    if (!caseInsensitive.has(folded)) caseInsensitive.set(folded, []);
    caseInsensitive.get(folded).push(section);
  }

  return { exact, caseInsensitive };
}

function diagnoseSectionsAndRegistries(sections, diagnostics) {
  const { exact, caseInsensitive } = buildIndexes(sections);

  for (const [name, matches] of exact) {
    if (matches.length > 1) {
      addDiagnostic(diagnostics, "warning", "DUPLICATE_SECTION", `Section ${name} occurs more than once`, {
        sectionName: name,
        sourceLine: matches[1].sourceLine,
        details: { sourceLines: matches.map(({ sourceLine }) => sourceLine) },
      });
    }
  }

  for (const [foldedName, matches] of caseInsensitive) {
    const spellings = [...new Set(matches.map(({ name }) => name))];
    if (spellings.length > 1) {
      addDiagnostic(
        diagnostics,
        "warning",
        "SECTION_CASE_COLLISION",
        `Case-insensitive section name collision: ${spellings.join(", ")}`,
        {
          sectionName: foldedName,
          sourceLine: matches[1].sourceLine,
          details: { sections: matches.map(({ name, sourceLine }) => ({ name, sourceLine })) },
        },
      );
    }
  }

  const registeredIds = new Map();
  for (const registryName of REGISTRY_NAMES) {
    const registrySections = exact.get(registryName) ?? [];
    for (const registry of registrySections) {
      for (const property of registry.properties) {
        if (!/^\d+$/.test(property.name) || !property.value) continue;
        const foldedId = property.value.toLowerCase();
        const prior = registeredIds.get(foldedId);
        if (prior) {
          addDiagnostic(
            diagnostics,
            "warning",
            "DUPLICATE_REGISTRY_ID",
            `Registered object ${property.value} occurs more than once`,
            {
              sectionName: registryName,
              propertyName: property.name,
              sourceLine: property.sourceLine,
              details: { first: prior, duplicate: { registryName, sourceLine: property.sourceLine } },
            },
          );
        } else {
          registeredIds.set(foldedId, { registryName, sourceLine: property.sourceLine, internalId: property.value });
        }

        const exactMatches = exact.get(property.value) ?? [];
        const foldedMatches = caseInsensitive.get(foldedId) ?? [];
        if (exactMatches.length === 1) continue;
        if (exactMatches.length > 1 || foldedMatches.length > 1) {
          addDiagnostic(
            diagnostics,
            "warning",
            "AMBIGUOUS_REGISTERED_SECTION",
            `Registered object ${property.value} resolves to multiple sections`,
            {
              sectionName: registryName,
              propertyName: property.name,
              sourceLine: property.sourceLine,
              details: { matches: foldedMatches.map(({ name, sourceLine }) => ({ name, sourceLine })) },
            },
          );
        } else if (foldedMatches.length === 0) {
          addDiagnostic(
            diagnostics,
            "warning",
            "MISSING_REGISTERED_SECTION",
            `Registered object ${property.value} has no matching section`,
            {
              sectionName: registryName,
              propertyName: property.name,
              sourceLine: property.sourceLine,
              details: { internalId: property.value },
            },
          );
        }
      }
    }
  }
}

function parseIni(text, fileName) {
  const sections = [];
  const diagnostics = [];
  const lines = splitPhysicalLines(text);
  let current = null;

  for (const line of lines) {
    const parseText = line.sourceLine === 1 ? line.rawText.replace(/^\uFEFF/, "") : line.rawText;
    const trimmed = parseText.trim();
    line.sectionOrder = current?.order ?? null;
    line.propertyOrder = null;

    if (!trimmed) {
      line.kind = "blank";
      continue;
    }
    if (trimmed.startsWith(";") || trimmed.startsWith("//")) {
      line.kind = "comment";
      continue;
    }

    const sectionMatch = trimmed.match(/^\[([^\]]+)](.*)$/);
    if (sectionMatch) {
      const trailer = sectionTrailer(sectionMatch[2]);
      current = {
        name: sectionMatch[1].trim(),
        order: sections.length,
        sourceLine: line.sourceLine,
        rawHeader: line.rawText,
        commentText: trailer.commentText,
        properties: [],
      };
      sections.push(current);
      line.kind = "section";
      line.sectionOrder = current.order;
      if (!trailer.valid) {
        addDiagnostic(
          diagnostics,
          "warning",
          "UNRECOGNIZED_SECTION_TRAILER",
          "Section header has an unrecognized trailer; the section was retained",
          { sectionName: current.name, sourceLine: line.sourceLine, details: { trailer: sectionMatch[2] } },
        );
      }
      continue;
    }

    const separator = parseText.indexOf("=");
    if (separator < 0) {
      line.kind = "unparsed";
      addDiagnostic(diagnostics, "warning", "UNPARSED_LINE", "Non-comment source line was not recognized", {
        sectionName: current?.name ?? null,
        sourceLine: line.sourceLine,
        details: { rawText: line.rawText },
      });
      continue;
    }

    const name = parseText.slice(0, separator).trim();
    const rawValue = parseText.slice(separator + 1).trim();
    if (!current) {
      line.kind = "unparsed";
      addDiagnostic(diagnostics, "error", "PROPERTY_BEFORE_SECTION", "Property appears before any section", {
        propertyName: name || null,
        sourceLine: line.sourceLine,
        details: { rawText: line.rawText },
      });
      continue;
    }
    if (!name) {
      line.kind = "unparsed";
      addDiagnostic(diagnostics, "error", "EMPTY_PROPERTY_NAME", "Property name is empty", {
        sectionName: current.name,
        sourceLine: line.sourceLine,
        details: { rawText: line.rawText },
      });
      continue;
    }

    const normalized = normalizePropertyValue(rawValue);
    const property = {
      name,
      value: normalized.value,
      rawValue,
      commentText: normalized.commentText,
      normalizationRule: normalized.normalizationRule,
      order: current.properties.length,
      sourceLine: line.sourceLine,
    };
    const duplicate = current.properties.find(({ name: priorName }) => priorName.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      addDiagnostic(diagnostics, "warning", "DUPLICATE_PROPERTY", `Property ${name} occurs more than once`, {
        sectionName: current.name,
        propertyName: name,
        sourceLine: line.sourceLine,
        details: { firstSourceLine: duplicate.sourceLine },
      });
    }

    current.properties.push(property);
    line.kind = "property";
    line.sectionOrder = current.order;
    line.propertyOrder = property.order;
  }

  diagnoseSectionsAndRegistries(sections, diagnostics);
  return { lines, sections, diagnostics };
}

async function parseSource(filePath, encoding) {
  const absolutePath = resolve(filePath);
  const bytes = await readFile(absolutePath);
  const decoder = new TextDecoder(encoding, { fatal: false });
  const text = decoder.decode(bytes);
  const parsed = parseIni(text, absolutePath);

  if (text.includes("\uFFFD")) {
    addDiagnostic(
      parsed.diagnostics,
      "warning",
      "DECODE_REPLACEMENT_CHARACTER",
      "Decoded text contains a replacement character; verify the selected encoding",
    );
  }

  return {
    fileName: absolutePath.split(/[\\/]/).at(-1),
    inputPath: filePath,
    byteSize: bytes.byteLength,
    decodedCharacterCount: text.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    encoding,
    bom: text.startsWith("\uFEFF") ? "unicode-bom" : "none",
    lineCount: parsed.lines.length,
    sectionCount: parsed.sections.length,
    propertyCount: parsed.sections.reduce((total, section) => total + section.properties.length, 0),
    diagnosticCount: parsed.diagnostics.length,
    diagnosticSummary: parsed.diagnostics.reduce((summary, { severity }) => {
      summary[severity] = (summary[severity] ?? 0) + 1;
      return summary;
    }, {}),
    ...parsed,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const sources = [];
  for (const file of options.files) sources.push(await parseSource(file, options.encoding));

  const output = {
    schemaVersion: SCHEMA_VERSION,
    parserVersion: PARSER_VERSION,
    warning: "Raw parsed source only. Do not promote sections to game units without curation.",
    sources,
  };

  const outputPath = resolve(options.out);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");

  for (const source of sources) {
    process.stdout.write(
      `${source.fileName}: ${source.lineCount} lines, ${source.sectionCount} sections, ` +
        `${source.propertyCount} properties, ${source.diagnosticCount} diagnostics, sha256=${source.sha256}\n`,
    );
  }
  process.stdout.write(`Wrote ${outputPath}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
