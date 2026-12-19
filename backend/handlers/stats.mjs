import { getItem, scanAll, cityStatKey } from "../db.mjs";
import { ok } from "../utils/http.mjs";
import { sameCity } from "../utils/validate.mjs";
import { remainingOf } from "../utils/tx.mjs";

/**
 * GET /stats?city=Delhi
 * { registeredShelters, donationPoints, needyShelters, sheltersServed,
 *   deliveredQty, deliveredCount, conflictsPrevented, claimAttempts }
 */
export async function getStats(event) {
  const city = (event.queryStringParameters?.city || "").trim() || null;
  const inCity = (c) => !city || sameCity(c, city);

  const [users, needs, donations, deliveries, counters] = await Promise.all([
    scanAll("users", (u) => inCity(u.city)),
    scanAll("needs", (n) => inCity(n.city)),
    scanAll("donations", (d) => inCity(d.city)),
    scanAll("deliveries", (d) => d.status === "RECEIVED" && inCity(d.city)),
    getItem("stats", city ? cityStatKey(city) : "GLOBAL"),
  ]);

  // Donation points = distinct pickup locations (a donor with two bundles at one address counts once).
  const points = new Set(
    donations.map((d) =>
      typeof d.lat === "number" && typeof d.lng === "number"
        ? `${d.lat.toFixed(4)},${d.lng.toFixed(4)}`
        : `donor:${d.donorId}`
    )
  );

  const needy = new Set(
    needs.filter((n) => n.status === "OPEN" && remainingOf(n) > 0).map((n) => n.shelterId)
  );
  const served = new Set(deliveries.map((d) => d.shelterId).filter(Boolean));

  return ok({
    city,
    registeredShelters: users.filter((u) => u.role === "shelter").length,
    donationPoints: points.size,
    needyShelters: needy.size,
    sheltersServed: served.size,
    deliveredQty: Number(counters?.deliveredQty ?? 0),
    deliveredCount: Number(counters?.deliveredCount ?? 0),
    conflictsPrevented: Number(counters?.conflictsPrevented ?? 0),
    claimAttempts: Number(counters?.claimAttempts ?? 0),
    serverTime: Date.now(),
  });
}
