import { scanAll } from "../db.mjs";
import { ok } from "../utils/http.mjs";
import { releaseExpiredClaims } from "../utils/expiry.mjs";
import { sameCity } from "../utils/validate.mjs";
import { remainingOf } from "../utils/tx.mjs";

/** GET /state?city=Delhi — everything the board needs, polled every ~3 s. */
export async function getState(event) {
  const city = (event.queryStringParameters?.city || "").trim() || null;

  await releaseExpiredClaims();

  const [needs, donations, deliveries, users] = await Promise.all([
    scanAll("needs"),
    scanAll("donations"),
    scanAll("deliveries"),
    scanAll("users"),
  ]);

  const needCity = new Map(needs.map((n) => [n.needId, n.city]));
  const inCity = (c) => !city || sameCity(c, city);

  return ok({
    city,
    serverTime: Date.now(),
    needs: needs
      .filter((n) => inCity(n.city))
      .map((n) => ({ ...n, remaining: remainingOf(n) }))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    donations: donations
      .filter((d) => inCity(d.city))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    deliveries: deliveries
      .filter((d) => inCity(d.city ?? needCity.get(d.needId)))
      .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    users: users.filter((u) => inCity(u.city)),
  });
}
