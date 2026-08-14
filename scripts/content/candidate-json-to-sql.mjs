#!/usr/bin/env node

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const REGISTRIES = {
  InfantryTypes: "infantry",
  VehicleTypes: "vehicle",
  AircraftTypes: "aircraft",
  BuildingTypes: "building",
};

const RESOLUTION_RULE = "registry-section-resolution-v1";

function parseArgs(argv) {
  const options = { input: null, out: null, report: null, version: null, database: "guess_ra2_unit" };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--input") options.input = argv[++index];
    else if (arg === "--out") options.out = argv[++index];
    else if (arg === "--report") options.report = argv[++index];
    else if (arg === "--version") options.version = argv[++index];
    else if (arg === "--database") options.database = argv[++index];
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!/^[A-Za-z0-9_]+$/.test(options.database)) throw new Error("Invalid database identifier");

  if (!options.input || !options.out || !options.report || !options.version) {
    throw new Error(
      "Usage: node scripts/content/candidate-json-to-sql.mjs " +
        "--input content/staging/raw-rules.json " +
        "--out content/staging/import-candidates.sql " +
        "--report content/staging/candidate-report.json " +
        "--version ra2yr-raw-1",
    );
  }

  return options;
}

function sqlString(value) {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "''")
    .replaceAll("\0", "\\0")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")}'`;
}

function jsonSql(value) {
  return value === null || value === undefined ? "NULL" : sqlString(JSON.stringify(value));
}

function normalizeInternalId(rawInternalId) {
  return rawInternalId.trim().toUpperCase();
}

function indexSections(sections) {
  const exact = new Map();
  const folded = new Map();

  for (const section of sections) {
    if (!exact.has(section.name)) exact.set(section.name, []);
    exact.get(section.name).push(section);

    const foldedName = section.name.toLowerCase();
    if (!folded.has(foldedName)) folded.set(foldedName, []);
    folded.get(foldedName).push(section);
  }

  return { exact, folded };
}

function findRegistry(source, registryName) {
  const matches = source.sections.filter(({ name }) => name === registryName);
  if (matches.length !== 1) {
    throw new Error(`${source.fileName}: expected exactly one [${registryName}] section, found ${matches.length}`);
  }
  return matches[0];
}

function resolveRegisteredSection(rawInternalId, indexes) {
  const exactMatches = indexes.exact.get(rawInternalId) ?? [];
  const foldedMatches = indexes.folded.get(rawInternalId.toLowerCase()) ?? [];

  if (exactMatches.length === 1) {
    const hasCaseCollision = foldedMatches.some(({ name }) => name !== rawInternalId);
    return {
      section: exactMatches[0],
      status: "normalized",
      confidence: "exact",
      warningCode: hasCaseCollision ? "SECTION_CASE_COLLISION_EXACT_WINS" : null,
      resolution: "exact",
      matches: foldedMatches,
    };
  }

  if (exactMatches.length > 1) {
    return {
      section: null,
      status: "review",
      confidence: "manual-required",
      warningCode: "AMBIGUOUS_EXACT_SECTION",
      resolution: "ambiguous-exact",
      matches: exactMatches,
    };
  }

  if (foldedMatches.length === 1) {
    return {
      section: foldedMatches[0],
      status: "review",
      confidence: "derived",
      warningCode: "CASE_INSENSITIVE_SECTION_MATCH",
      resolution: "case-insensitive",
      matches: foldedMatches,
    };
  }

  if (foldedMatches.length > 1) {
    return {
      section: null,
      status: "review",
      confidence: "manual-required",
      warningCode: "AMBIGUOUS_CASE_INSENSITIVE_SECTION",
      resolution: "ambiguous-case-insensitive",
      matches: foldedMatches,
    };
  }

  return {
    section: null,
    status: "missing",
    confidence: "manual-required",
    warningCode: "MISSING_REGISTERED_SECTION",
    resolution: "missing",
    matches: [],
  };
}

function extractCandidates(source) {
  const indexes = indexSections(source.sections);
  const firstCandidateById = new Map();
  const candidates = [];

  for (const [registryName, registryKind] of Object.entries(REGISTRIES)) {
    const registry = findRegistry(source, registryName);
    const entries = registry.properties
      .filter(({ name }) => /^\d+$/.test(name))
      .sort((left, right) => Number(left.name) - Number(right.name));

    for (const entry of entries) {
      const rawInternalId = entry.value.trim();
      const normalizedInternalId = normalizeInternalId(rawInternalId);
      if (!rawInternalId) throw new Error(`${source.fileName}:${entry.sourceLine}: empty registry object ID`);
      if (rawInternalId.length > 255 || normalizedInternalId.length > 128) {
        throw new Error(`${source.fileName}:${entry.sourceLine}: registry object ID exceeds schema limits`);
      }

      const resolution = resolveRegisteredSection(rawInternalId, indexes);
      const firstCandidate = firstCandidateById.get(normalizedInternalId) ?? null;
      const isAlias = firstCandidate !== null;
      const candidate = {
        registryName,
        registryKind,
        registryOrder: Number(entry.name),
        registrySourceLine: entry.sourceLine,
        rawInternalId,
        normalizedInternalId,
        resolvedSectionOrder: resolution.section?.order ?? null,
        resolvedSectionName: resolution.section?.name ?? null,
        status: isAlias ? "alias" : resolution.status,
        exclusionReason: isAlias
          ? `Duplicate registry ID; canonical occurrence is ${firstCandidate.registryKind}:${firstCandidate.registryOrder}`
          : resolution.status === "missing"
            ? "Registered object has no exact or case-insensitive source section"
            : null,
        aliasTarget: isAlias
          ? { registryKind: firstCandidate.registryKind, registryOrder: firstCandidate.registryOrder }
          : null,
        confidence: resolution.confidence,
        warningCode: isAlias ? "DUPLICATE_REGISTRY_ID" : resolution.warningCode,
        resolution: resolution.resolution,
        matches: resolution.matches.map(({ name, order, sourceLine }) => ({ name, order, sourceLine })),
      };

      candidates.push(candidate);
      if (!firstCandidate) firstCandidateById.set(normalizedInternalId, candidate);
    }
  }

  return candidates;
}

function summarizeSource(source, candidates) {
  const statusCounts = Object.fromEntries(
    ["normalized", "review", "missing", "alias", "rejected", "promoted"].map((status) => [
      status,
      candidates.filter((candidate) => candidate.status === status).length,
    ]),
  );
  return {
    fileName: source.fileName,
    sha256: source.sha256,
    candidateCount: candidates.length,
    uniqueNormalizedIds: new Set(candidates.map(({ normalizedInternalId }) => normalizedInternalId)).size,
    statusCounts,
    unresolved: candidates
      .filter(({ status }) => status === "missing" || status === "review")
      .map(({ registryKind, registryOrder, rawInternalId, status, warningCode }) => ({
        registryKind,
        registryOrder,
        rawInternalId,
        status,
        warningCode,
      })),
    aliases: candidates
      .filter(({ status }) => status === "alias")
      .map(({ registryKind, registryOrder, rawInternalId, aliasTarget }) => ({
        registryKind,
        registryOrder,
        rawInternalId,
        aliasTarget,
      })),
  };
}

function buildCrossSourceSummary(extractedSources) {
  if (extractedSources.length !== 2) return null;
  const [left, right] = extractedSources.map(({ candidates }) =>
    new Set(candidates.map(({ normalizedInternalId }) => normalizedInternalId)),
  );
  const intersection = [...left].filter((id) => right.has(id));
  return {
    intersection: intersection.length,
    firstOnly: [...left].filter((id) => !right.has(id)).length,
    secondOnly: [...right].filter((id) => !left.has(id)).length,
  };
}

function buildSql(parsed, options, extractedSources) {
  const statements = [
    `USE \`${options.database}\`;`,
    "START TRANSACTION;",
    `SET @content_version_id = (SELECT \`id\` FROM \`content_versions\` WHERE \`version_key\` = ${sqlString(options.version)});`,
    "",
  ];

  extractedSources.forEach(({ source, candidates }, sourceIndex) => {
    const sourceVariable = `@candidate_source_${sourceIndex}`;
    statements.push(
      `SET ${sourceVariable} = (`,
      "  SELECT `id` FROM `source_files`",
      `  WHERE \`content_version_id\` = @content_version_id AND \`sha256\` = ${sqlString(source.sha256)}`,
      ");",
      "",
    );

    candidates.forEach((candidate) => {
      const resolvedSectionSql =
        candidate.resolvedSectionOrder === null
          ? "NULL"
          : `(SELECT \`id\` FROM \`raw_ini_sections\` WHERE \`source_file_id\` = ${sourceVariable} AND \`section_order\` = ${candidate.resolvedSectionOrder})`;
      const aliasTargetSql = candidate.aliasTarget ? "@alias_candidate_id" : "NULL";

      if (candidate.aliasTarget) {
        statements.push(
          "SET @alias_candidate_id = (",
          "  SELECT `id` FROM `candidate_objects`",
          `  WHERE \`source_file_id\` = ${sourceVariable}`,
          `    AND \`registry_kind\` = ${sqlString(candidate.aliasTarget.registryKind)}`,
          `    AND \`registry_order\` = ${candidate.aliasTarget.registryOrder}`,
          ");",
        );
      }

      statements.push(
        "INSERT INTO `candidate_objects` (",
        "  `content_version_id`, `source_file_id`, `registry_kind`, `registry_order`,",
        "  `raw_internal_id`, `normalized_internal_id`, `resolved_section_id`, `status`,",
        "  `exclusion_reason`, `alias_of_candidate_id`",
        ") VALUES (",
        `  @content_version_id, ${sourceVariable}, ${sqlString(candidate.registryKind)}, ${candidate.registryOrder},`,
        `  ${sqlString(candidate.rawInternalId)}, ${sqlString(candidate.normalizedInternalId)}, ${resolvedSectionSql}, ${sqlString(candidate.status)},`,
        `  ${sqlString(candidate.exclusionReason)}, ${aliasTargetSql}`,
        ") ON DUPLICATE KEY UPDATE",
        "  `id` = LAST_INSERT_ID(`id`),",
        "  `raw_internal_id` = VALUES(`raw_internal_id`),",
        "  `normalized_internal_id` = VALUES(`normalized_internal_id`),",
        "  `resolved_section_id` = IF(`status` IN ('rejected', 'promoted'), `resolved_section_id`, VALUES(`resolved_section_id`)),",
        "  `status` = IF(`status` IN ('rejected', 'promoted'), `status`, VALUES(`status`)),",
        "  `exclusion_reason` = IF(`status` IN ('rejected', 'promoted'), `exclusion_reason`, VALUES(`exclusion_reason`)),",
        "  `alias_of_candidate_id` = IF(`status` IN ('rejected', 'promoted'), `alias_of_candidate_id`, VALUES(`alias_of_candidate_id`));",
        "SET @candidate_id = LAST_INSERT_ID();",
        "INSERT INTO `candidate_field_values` (",
        "  `candidate_id`, `field_name`, `raw_value_json`, `proposed_value_json`,",
        "  `derivation_rule`, `confidence`, `warning_code`, `evidence_json`",
        ") VALUES (",
        `  @candidate_id, 'sourceSection', ${jsonSql({ internalId: candidate.rawInternalId })}, ${jsonSql(
          candidate.resolvedSectionName === null
            ? null
            : { sectionName: candidate.resolvedSectionName, sectionOrder: candidate.resolvedSectionOrder },
        )},`,
        `  ${sqlString(RESOLUTION_RULE)}, ${sqlString(candidate.confidence)}, ${sqlString(candidate.warningCode)}, ${jsonSql({
          registryName: candidate.registryName,
          registryOrder: candidate.registryOrder,
          registrySourceLine: candidate.registrySourceLine,
          resolution: candidate.resolution,
          matches: candidate.matches,
        })}`,
        ") ON DUPLICATE KEY UPDATE",
        "  `raw_value_json` = VALUES(`raw_value_json`),",
        "  `proposed_value_json` = VALUES(`proposed_value_json`),",
        "  `confidence` = VALUES(`confidence`),",
        "  `warning_code` = VALUES(`warning_code`),",
        "  `evidence_json` = VALUES(`evidence_json`);",
        "",
      );
    });
  });

  statements.push("COMMIT;", "");
  return statements.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const parsed = JSON.parse(await readFile(resolve(options.input), "utf8"));
  if (parsed.schemaVersion !== 2 || !Array.isArray(parsed.sources) || parsed.sources.length === 0) {
    throw new Error("Unsupported or empty parsed INI JSON");
  }

  const extractedSources = parsed.sources.map((source) => ({ source, candidates: extractCandidates(source) }));
  const report = {
    schemaVersion: 1,
    generatorVersion: "candidate-registry-v1",
    contentVersion: options.version,
    sources: extractedSources.map(({ source, candidates }) => summarizeSource(source, candidates)),
    crossSource: buildCrossSourceSummary(extractedSources),
  };

  const sqlPath = resolve(options.out);
  const reportPath = resolve(options.report);
  await mkdir(dirname(sqlPath), { recursive: true });
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(sqlPath, buildSql(parsed, options, extractedSources), "utf8");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");

  for (const source of report.sources) {
    process.stdout.write(
      `${source.fileName}: ${source.candidateCount} candidates, ${source.uniqueNormalizedIds} unique, ` +
        `${source.statusCounts.missing} missing, ${source.statusCounts.review} review, ${source.statusCounts.alias} aliases\n`,
    );
  }
  process.stdout.write(`Wrote ${sqlPath}\nWrote ${reportPath}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
