import { HttpError } from "./http.mjs";

export const ITEMS = ["blankets", "jackets", "sweaters", "other"];
export const ROLES = ["shelter", "donor", "volunteer"];
export const URGENCIES = ["normal", "urgent"];
export const MAX_QTY = 10000;

export function requireString(value, label, { max = 200 } = {}) {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, `Please add ${label}.`);
  }
  const v = value.trim();
  if (v.length > max) throw new HttpError(400, `${capitalize(label)} is too long (max ${max} characters).`);
  return v;
}

export function optionalString(value, label, { max = 500 } = {}) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new HttpError(400, `${capitalize(label)} should be text.`);
  const v = value.trim();
  if (v.length > max) throw new HttpError(400, `${capitalize(label)} is too long (max ${max} characters).`);
  return v || undefined;
}

export function requireId(value, label) {
  const v = requireString(value, label, { max: 128 });
  if (!/^[A-Za-z0-9_\-:.]+$/.test(v)) throw new HttpError(400, `That ${label} doesn't look right.`);
  return v;
}

export function requireItem(value) {
  const v = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!ITEMS.includes(v)) {
    throw new HttpError(400, `Please pick an item: ${ITEMS.join(", ")}.`);
  }
  return v;
}

export function requireQty(value, label = "a quantity") {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) {
    throw new HttpError(400, `Please enter ${label} of at least 1 (whole numbers only).`);
  }
  if (n > MAX_QTY) throw new HttpError(400, `That quantity looks too large (max ${MAX_QTY}).`);
  return n;
}

export function optionalUrgency(value) {
  if (value === undefined || value === null || value === "") return "normal";
  const v = String(value).trim().toLowerCase();
  if (!URGENCIES.includes(v)) throw new HttpError(400, "Urgency should be normal or urgent.");
  return v;
}

export function toNum(v) {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") return Number(v);
  return NaN;
}

/** Validates a lat/lng pair. Returns { lat, lng } or throws a friendly 400. */
export function requireLatLng(lat, lng, label = "a location pin") {
  const la = toNum(lat);
  const lo = toNum(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
    throw new HttpError(400, `Please drop ${label} on the map.`);
  }
  return { lat: la, lng: lo };
}

/** Like requireLatLng but returns null when nothing was supplied. */
export function optionalLatLng(lat, lng) {
  if ((lat === undefined || lat === null || lat === "") && (lng === undefined || lng === null || lng === "")) {
    return null;
  }
  return requireLatLng(lat, lng);
}

export const sameCity = (a, b) =>
  String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
