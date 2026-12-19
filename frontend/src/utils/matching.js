/**
 * Compute great-circle distance in kilometers using the Haversine formula.
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  if (
    lat1 == null ||
    lng1 == null ||
    lat2 == null ||
    lng2 == null
  ) {
    return 999;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Pure scoring function for nearest-first + urgency-first volunteer sorting.
 * Higher score = higher priority:
 *  - Urgent needs get a +50 boost
 *  - More unmet quantity (qty - qtyPromised) adds up to +30
 *  - Greater distance subtracts 4 points per km
 */
export function scoreNeed(need, volunteer) {
  const unmet = Math.max(0, (need.qty || 0) - (need.qtyPromised || 0));
  if (need.status !== 'OPEN' || unmet <= 0) {
    return -Infinity;
  }
  const distKm = haversineKm(
    volunteer?.lat,
    volunteer?.lng,
    need.lat,
    need.lng
  );
  const urgencyBoost = need.urgency === 'urgent' ? 50 : 0;
  const qtyScore = Math.min(unmet, 60) * 0.5;
  const distancePenalty = distKm * 4;
  return urgencyBoost + qtyScore - distancePenalty;
}

/**
 * Format distance nicely for mobile cards.
 */
export function formatDistance(km) {
  if (km == null || km > 500) return '—';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1)} km`;
}
