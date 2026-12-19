const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres between two lat/lng points. Pure function. */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Distance from a {lat,lng} origin to an item with lat/lng; Infinity if either is missing. */
export function distanceFrom(origin, item) {
  if (!origin || !isFiniteNum(origin.lat) || !isFiniteNum(origin.lng)) return Infinity;
  if (!item || !isFiniteNum(item.lat) || !isFiniteNum(item.lng)) return Infinity;
  return haversineKm(origin.lat, origin.lng, item.lat, item.lng);
}

/** Returns copies of items with `distanceKm` (rounded to 0.1) sorted nearest first. */
export function sortByDistance(items, origin) {
  return items
    .map((it) => {
      const d = distanceFrom(origin, it);
      return { ...it, distanceKm: Number.isFinite(d) ? Math.round(d * 10) / 10 : null };
    })
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
}

function isFiniteNum(v) {
  return typeof v === "number" && Number.isFinite(v);
}
