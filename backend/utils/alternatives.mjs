import { scanAll } from "../db.mjs";
import { sortByDistance } from "./geo.mjs";
import { sameCity } from "./validate.mjs";
import { remainingOf } from "./tx.mjs";

/**
 * Suggestions shown with "Just taken, try these instead": other OPEN needs for
 * the same item that still need something, and AVAILABLE bundles of that item,
 * both in the same city and nearest first.
 */
export async function findAlternatives({ city, item, origin, excludeNeedId, excludeDonationId, limit = 5 }) {
  const [needs, donations] = await Promise.all([
    scanAll(
      "needs",
      (n) =>
        n.status === "OPEN" &&
        sameCity(n.city, city) &&
        n.item === item &&
        n.needId !== excludeNeedId &&
        remainingOf(n) > 0
    ),
    scanAll(
      "donations",
      (d) =>
        d.status === "AVAILABLE" &&
        sameCity(d.city, city) &&
        d.item === item &&
        d.donationId !== excludeDonationId
    ),
  ]);

  return {
    needs: sortByDistance(needs, origin)
      .slice(0, limit)
      .map((n) => ({ ...n, remaining: remainingOf(n) })),
    donations: sortByDistance(donations, origin).slice(0, limit),
  };
}
