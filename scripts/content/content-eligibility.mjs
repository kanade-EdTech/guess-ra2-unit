import { lowerKeyProperties } from "./derive-unit-fields.mjs";

const CIVILIAN_MOBILE_IDS = new Set([
  "COW", "ALL", "POLARB", "JOSH", "CAML", "DNOA", "DNOB",
  "CAR", "BUS", "WINI", "PICK", "TRUCKA", "TRUCKB", "PROPA", "CONA", "COP", "EUROC",
  "LIMO", "STANG", "SUVB", "SUVW", "TAXI", "PTRUCK", "CRUISE", "TUG", "YCAB", "DDBX",
  "BCAB", "JEEP", "DOLY", "CBLC", "FTRK", "AMBU", "CIVP",
]);

function value(properties, name) {
  return properties.values.get(name.toLowerCase()) ?? null;
}

function truthy(input) {
  return /^(yes|true|1)$/i.test(input ?? "");
}

export function civilianMobileReason(section, internalId) {
  const properties = lowerKeyProperties(section);
  if (truthy(value(properties, "Civilian")) || /^civilian$/i.test(value(properties, "Category") ?? "")) {
    return "explicit-civilian";
  }
  if (CIVILIAN_MOBILE_IDS.has(internalId.toLocaleUpperCase("en"))) return "civilian-or-animal-registry-id";
  return null;
}

export function isEngineerCapturableNeutralBuilding(section) {
  const properties = lowerKeyProperties(section);
  const owner = String(value(properties, "Owner") ?? "").trim();
  return owner === ""
    && truthy(value(properties, "Capturable"))
    && truthy(value(properties, "NeedsEngineer"));
}

export { CIVILIAN_MOBILE_IDS };
