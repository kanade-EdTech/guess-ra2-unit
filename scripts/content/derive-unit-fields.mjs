const FIELD_RULE_VERSION = "ra2yr-field-derivation-v2";
const DPS_FORMULA_VERSION = "panel-dps-15fps-v1";
const TRANSPORT_VALUES = new Set([0, 1, 5, 10, 12]);

const COUNTRY_TO_FACTION = new Map([
  ["british", "allies"],
  ["french", "allies"],
  ["germans", "allies"],
  ["americans", "allies"],
  ["alliance", "allies"],
  ["russians", "soviets"],
  ["confederation", "soviets"],
  ["africans", "soviets"],
  ["arabs", "soviets"],
  ["yuricountry", "yuri"],
]);

const SPECIAL_WEAPON_FLAGS = [
  "drainweapon",
  "infinitemindcontrol",
  "limbolaunch",
  "parasite",
  "radlevel",
  "spawner",
  "suicide",
];
const SPECIAL_WARHEAD_FLAGS = [
  "emEffect",
  "locomotor",
  "mindcontrol",
  "mutation",
  "parasite",
  "permanentmindcontrol",
  "psychedelic",
  "psychicdamage",
  "temporal",
];

function lowerKeyProperties(section) {
  const values = new Map();
  const evidence = new Map();
  for (const property of section?.properties ?? []) {
    const key = property.name.toLowerCase();
    values.set(key, property.value);
    evidence.set(key, property);
  }
  return { values, evidence };
}

function value(properties, name) {
  return properties.values.get(name.toLowerCase()) ?? null;
}

function sourceProperty(properties, name) {
  const property = properties.evidence.get(name.toLowerCase());
  if (!property) return null;
  return { name: property.name, value: property.value, sourceLine: property.sourceLine };
}

function truthy(input) {
  return /^(yes|true|1)$/i.test(input ?? "");
}

function csv(input) {
  return String(input ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function finiteNumber(input) {
  if (input === null || input === undefined || String(input).trim() === "") return null;
  const parsed = Number(input);
  return Number.isFinite(parsed) ? parsed : null;
}

function integer(input) {
  if (!/^-?\d+$/.test(String(input ?? "").trim())) return null;
  return Number(input);
}

function result(fieldName, proposedValue, confidence, warningCode, rawValue, evidence, suffix) {
  return {
    fieldName,
    rawValue,
    proposedValue,
    derivationRule: `${FIELD_RULE_VERSION}:${suffix}`,
    confidence,
    warningCode,
    evidence,
  };
}

function sectionEvidence(context, propertyNames = [], referencedSections = []) {
  return {
    sourceFile: context.source.fileName,
    sectionName: context.section.name,
    sectionOrder: context.section.order,
    sectionSourceLine: context.section.sourceLine,
    properties: propertyNames
      .map((name) => sourceProperty(context.properties, name))
      .filter(Boolean),
    referencedSections,
  };
}

function factionsFromCountries(countries) {
  return [...new Set(countries.map((country) => COUNTRY_TO_FACTION.get(country.toLowerCase())).filter(Boolean))].sort();
}

function isSupportedFactionSet(factions) {
  const key = factions.join(",");
  return ["allies", "neutral", "soviets", "yuri", "allies,soviets", "soviets,yuri"].includes(key);
}

export function deriveFactions(context) {
  const owner = csv(value(context.properties, "Owner"));
  const secretHouses = csv(value(context.properties, "SecretHouses"));
  const ownerFactions = factionsFromCountries(owner);
  const secretFactions = factionsFromCountries(secretHouses);
  const proposed = secretFactions.length === 1 ? secretFactions : ownerFactions;
  const supported = proposed.length > 0 && isSupportedFactionSet(proposed);
  const warningCode = !supported
    ? "UNSUPPORTED_OR_MISSING_FACTION_SET"
    : secretFactions.length > 0 || ownerFactions.length !== 1
      ? "FACTION_REQUIRES_PRODUCTION_REVIEW"
      : "FACTION_REQUIRES_HUMAN_REVIEW";
  return result(
    "factions",
    supported ? proposed : null,
    "manual-required",
    warningCode,
    { owner, secretHouses },
    sectionEvidence(context, ["Owner", "SecretHouses", "ForbiddenHouses", "RequiredHouses"]),
    "factions",
  );
}

export function deriveUnitType(context) {
  const naval = truthy(value(context.properties, "Naval"));
  const consideredAircraft = truthy(value(context.properties, "ConsideredAircraft"));
  let proposedValue;
  if (context.registryKind === "infantry") proposedValue = "infantry";
  else if (context.registryKind === "aircraft" || consideredAircraft) proposedValue = "aircraft-only";
  else if (context.registryKind === "vehicle" && naval) proposedValue = "naval";
  else if (context.registryKind === "vehicle") proposedValue = "vehicle";
  else proposedValue = null;
  return result(
    "unitType",
    proposedValue,
    proposedValue ? "derived" : "manual-required",
    proposedValue ? null : "BUILDING_CLASSIFICATION_REQUIRES_REVIEW",
    { registryKind: context.registryKind, naval, consideredAircraft },
    sectionEvidence(context, ["Naval", "ConsideredAircraft", "MovementZone", "Category"]),
    "unit-type",
  );
}

export function deriveTransportCapacity(context) {
  const rawPassengers = value(context.properties, "Passengers");
  const parsed = rawPassengers === null ? 0 : integer(rawPassengers);
  const valid = parsed !== null && TRANSPORT_VALUES.has(parsed);
  return result(
    "transportCapacity",
    valid ? parsed : null,
    valid ? (rawPassengers === null ? "derived" : "exact") : "manual-required",
    valid ? null : "UNSUPPORTED_TRANSPORT_CAPACITY",
    { passengers: rawPassengers },
    sectionEvidence(context, ["Passengers", "SizeLimit", "PipScale"]),
    rawPassengers === null ? "transport-default-zero" : "transport-explicit",
  );
}

export function deriveTurretType(context) {
  const turret = value(context.properties, "Turret");
  const hasPrimary = Boolean(value(context.properties, "Primary"));
  const deployWeaponEvidence = ["DeployFire", "IsSimpleDeployer"].some((name) => truthy(value(context.properties, name)))
    || value(context.properties, "DeployFireWeapon") !== null;
  const transformationEvidence = Boolean(value(context.properties, "DeploysInto"));
  const movingFireEvidence = truthy(value(context.properties, "OpportunityFire"))
    || truthy(value(context.properties, "OmniFire"));
  const hasTurret = truthy(turret) && hasPrimary;

  let proposedValue = "none";
  let confidence = "derived";
  let warningCode = null;
  if (hasTurret && movingFireEvidence) {
    proposedValue = "free";
  } else if (hasTurret && deployWeaponEvidence) {
    proposedValue = "stationary-only";
    confidence = "manual-required";
    warningCode = "DEPLOYED_TURRET_REQUIRES_REVIEW";
  } else if (hasTurret) {
    proposedValue = "free";
    confidence = "manual-required";
    warningCode = "TURRET_MOBILITY_REQUIRES_REVIEW";
  }
  return result(
    "turretType",
    proposedValue,
    confidence,
    warningCode,
    { turret, hasPrimary, hasTurret, deployWeaponEvidence, transformationEvidence, movingFireEvidence },
    sectionEvidence(context, [
      "Turret",
      "Primary",
      "OpportunityFire",
      "OmniFire",
      "DeployFire",
      "DeployFireWeapon",
      "IsSimpleDeployer",
      "DeploysInto",
    ]),
    "turret-type",
  );
}

function resolveSection(context, sectionName) {
  if (!sectionName) return null;
  const exact = context.sectionsExact.get(sectionName) ?? [];
  if (exact.length === 1) return exact[0];
  return null;
}

export function deriveWeapons(context) {
  const primary = value(context.properties, "Primary");
  const secondary = value(context.properties, "Secondary");
  const deployFire = truthy(value(context.properties, "DeployFire"));
  const deployFireWeapon = value(context.properties, "DeployFireWeapon");
  const deployed = deployFire && secondary ? secondary : deployFireWeapon === "1" && secondary ? secondary : null;
  const referencedSections = [primary, secondary]
    .filter(Boolean)
    .map((name) => resolveSection(context, name))
    .filter(Boolean)
    .map(({ name, order, sourceLine }) => ({ name, order, sourceLine }));
  const ambiguous = Boolean(secondary) || deployFire || deployFireWeapon !== null;
  return result(
    "weapons",
    { primary, deployed },
    ambiguous ? "manual-required" : primary ? "derived" : "exact",
    ambiguous ? "WEAPON_ROLE_REQUIRES_REVIEW" : null,
    { primary, secondary, deployFire, deployFireWeapon },
    sectionEvidence(context, ["Primary", "Secondary", "DeployFire", "DeployFireWeapon"], referencedSections),
    "weapon-roles",
  );
}

function primaryWeaponContext(context) {
  const primaryId = value(context.properties, "Primary");
  const weaponSection = resolveSection(context, primaryId);
  const weaponProperties = lowerKeyProperties(weaponSection);
  const warheadId = value(weaponProperties, "Warhead");
  const warheadSection = resolveSection(context, warheadId);
  return {
    primaryId,
    weaponSection,
    weaponProperties,
    warheadId,
    warheadSection,
    warheadProperties: lowerKeyProperties(warheadSection),
  };
}

function weaponEvidence(weaponContext) {
  return [weaponContext.weaponSection, weaponContext.warheadSection]
    .filter(Boolean)
    .map(({ name, order, sourceLine }) => ({ name, order, sourceLine }));
}

export function deriveRange(context) {
  const weapon = primaryWeaponContext(context);
  if (!weapon.primaryId) {
    return result(
      "range",
      null,
      "derived",
      null,
      { primary: null, range: null },
      sectionEvidence(context, ["Primary"]),
      "range-none",
    );
  }
  const rawRange = value(weapon.weaponProperties, "Range");
  const parsedRange = finiteNumber(rawRange);
  const valid = weapon.weaponSection && parsedRange !== null && parsedRange >= 0;
  return result(
    "range",
    valid ? parsedRange : null,
    valid ? "derived" : "manual-required",
    valid ? null : weapon.weaponSection ? "NON_COMPARABLE_WEAPON_RANGE" : "PRIMARY_WEAPON_SECTION_MISSING",
    { primary: weapon.primaryId, range: rawRange },
    sectionEvidence(context, ["Primary"], weaponEvidence(weapon)),
    "primary-range",
  );
}

function specialWeaponReasons(weapon) {
  const reasons = [];
  for (const flag of SPECIAL_WEAPON_FLAGS) {
    if (truthy(value(weapon.weaponProperties, flag)) || value(weapon.weaponProperties, flag) !== null && flag === "radlevel") {
      reasons.push(`weapon:${flag}`);
    }
  }
  for (const flag of SPECIAL_WARHEAD_FLAGS) {
    if (truthy(value(weapon.warheadProperties, flag))) reasons.push(`warhead:${flag}`);
  }
  return reasons;
}

export function deriveDps(context) {
  const weapon = primaryWeaponContext(context);
  if (!weapon.primaryId) {
    return result(
      "dps",
      null,
      "derived",
      null,
      { primary: null },
      sectionEvidence(context, ["Primary"]),
      "dps-none",
    );
  }
  if (!weapon.weaponSection) {
    return result(
      "dps",
      null,
      "manual-required",
      "PRIMARY_WEAPON_SECTION_MISSING",
      { primary: weapon.primaryId },
      sectionEvidence(context, ["Primary"]),
      "dps-unresolved",
    );
  }

  const specialReasons = specialWeaponReasons(weapon);
  if (specialReasons.length > 0) {
    return result(
      "dps",
      null,
      "derived",
      null,
      { primary: weapon.primaryId, specialReasons },
      sectionEvidence(context, ["Primary"], weaponEvidence(weapon)),
      "dps-special-none",
    );
  }

  const damage = finiteNumber(value(weapon.weaponProperties, "Damage"));
  const rof = finiteNumber(value(weapon.weaponProperties, "ROF"));
  const rawBurst = value(weapon.weaponProperties, "Burst");
  const burst = rawBurst === null ? 1 : finiteNumber(rawBurst);
  const valid = damage !== null && damage >= 0 && rof !== null && rof > 0 && burst !== null && burst > 0;
  const dps = valid ? Number(((damage * burst * 15) / rof).toFixed(4)) : null;
  return result(
    "dps",
    dps,
    valid ? "derived" : "manual-required",
    valid ? null : "DPS_INPUTS_INCOMPLETE_OR_INVALID",
    { primary: weapon.primaryId, damage, rof, burst, burstDefaulted: rawBurst === null },
    {
      ...sectionEvidence(context, ["Primary"], weaponEvidence(weapon)),
      formulaVersion: DPS_FORMULA_VERSION,
    },
    valid ? "panel-dps" : "dps-unresolved",
  );
}

function prerequisiteTier(context) {
  const general = context.generalProperties;
  const radarSet = new Set(csv(value(general, "PrerequisiteRadar")).map((item) => item.toUpperCase()));
  const techSet = new Set(csv(value(general, "PrerequisiteTech")).map((item) => item.toUpperCase()));
  const visited = new Set();

  function walk(token) {
    const normalized = token.toUpperCase();
    if (normalized === "TECH" || techSet.has(normalized)) return 3;
    if (normalized === "RADAR" || radarSet.has(normalized)) return 2;
    if (visited.has(normalized)) return 1;
    visited.add(normalized);
    const section = resolveSection(context, token) ?? resolveSection(context, normalized);
    if (!section) return 1;
    const props = lowerKeyProperties(section);
    return Math.max(1, ...csv(value(props, "Prerequisite")).map(walk));
  }

  return Math.max(1, ...csv(value(context.properties, "Prerequisite")).map(walk));
}

export function deriveTechTier(context) {
  const stolen = [...context.properties.values.entries()].some(
    ([name, rawValue]) => name.startsWith("requiresstolen") && truthy(rawValue),
  );
  const techLevel = integer(value(context.properties, "TechLevel"));
  if (stolen) {
    return result(
      "techTier",
      "t4-spy",
      "derived",
      null,
      { techLevel, prerequisite: value(context.properties, "Prerequisite"), stolenTech: true },
      sectionEvidence(context, ["TechLevel", "Prerequisite", "RequiresStolenAlliedTech", "RequiresStolenSovietTech", "RequiresStolenThirdTech"]),
      "tech-stolen",
    );
  }
  if (techLevel === null || techLevel < 0) {
    return result(
      "techTier",
      null,
      "manual-required",
      "NON_PRODUCIBLE_TECH_REQUIRES_REVIEW",
      { techLevel, prerequisite: value(context.properties, "Prerequisite") },
      sectionEvidence(context, ["TechLevel", "Prerequisite"]),
      "tech-unresolved",
    );
  }
  const tier = prerequisiteTier(context);
  const proposedValue = tier >= 3 ? "t3-lab" : tier === 2 ? "t2-radar" : "t1";
  return result(
    "techTier",
    proposedValue,
    "derived",
    null,
    { techLevel, prerequisite: value(context.properties, "Prerequisite"), prerequisiteTier: tier },
    sectionEvidence(context, ["TechLevel", "Prerequisite"]),
    "tech-prerequisite-graph",
  );
}

export function deriveFootprint(context) {
  const mobile = ["infantry", "vehicle", "aircraft"].includes(context.registryKind);
  return result(
    "footprint",
    mobile ? "<1" : null,
    mobile ? "exact" : "manual-required",
    mobile ? null : "ART_FOUNDATION_REQUIRED",
    { registryKind: context.registryKind },
    sectionEvidence(context, ["Foundation", "Image"]),
    mobile ? "mobile-footprint" : "building-footprint",
  );
}

export function deriveControlType(context) {
  const immuneToPsionics = truthy(value(context.properties, "ImmuneToPsionics"));
  const immuneToPsionicWeapons = truthy(value(context.properties, "ImmuneToPsionicWeapons"));
  const proposedValue = immuneToPsionics || immuneToPsionicWeapons ? "immune" : "yuri";
  return result(
    "controlType",
    proposedValue,
    "manual-required",
    "CONTROL_MECHANICS_REQUIRE_REVIEW",
    { immuneToPsionics, immuneToPsionicWeapons },
    sectionEvidence(context, ["ImmuneToPsionics", "ImmuneToPsionicWeapons", "Organic", "Natural", "Unnatural"]),
    "control-heuristic",
  );
}

export function deriveCost(context) {
  const rawCost = value(context.properties, "Cost");
  const parsedCost = rawCost === null ? null : integer(rawCost);
  const valid = parsedCost === null || parsedCost >= 0;
  return result(
    "cost",
    valid ? parsedCost : null,
    valid ? (rawCost === null ? "derived" : "exact") : "manual-required",
    valid ? null : "INVALID_COST",
    { cost: rawCost },
    sectionEvidence(context, ["Cost", "TechLevel", "Prerequisite"]),
    rawCost === null ? "cost-none" : "cost-explicit",
  );
}

export const DERIVERS = [
  deriveFactions,
  deriveUnitType,
  deriveTransportCapacity,
  deriveTurretType,
  deriveWeapons,
  deriveRange,
  deriveDps,
  deriveTechTier,
  deriveFootprint,
  deriveControlType,
  deriveCost,
];

export function createDerivationContext(source, section, registryKind) {
  const sectionsExact = new Map();
  for (const candidateSection of source.sections) {
    if (!sectionsExact.has(candidateSection.name)) sectionsExact.set(candidateSection.name, []);
    sectionsExact.get(candidateSection.name).push(candidateSection);
  }
  const generalSection = (sectionsExact.get("General") ?? [])[0] ?? null;
  return {
    source,
    section,
    registryKind,
    properties: lowerKeyProperties(section),
    sectionsExact,
    generalProperties: lowerKeyProperties(generalSection),
  };
}

export function deriveAllFields(context) {
  return DERIVERS.map((derive) => derive(context));
}

export { DPS_FORMULA_VERSION, FIELD_RULE_VERSION, lowerKeyProperties };
