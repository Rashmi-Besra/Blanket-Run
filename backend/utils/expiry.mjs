import { TABLES, getItem, scanAll, transactWrite } from "../db.mjs";
import { retryOnConflict, needUpdateItem, floor0 } from "./tx.mjs";

/**
 * Lazy claim expiry (no DynamoDB TTL, which can lag by hours).
 *
 * Every delivery still CLAIMED whose expiresAt is in the past is moved to
 * EXPIRED, its donation goes back to AVAILABLE, and its qty is taken out of the
 * need's qtyPromised (floored at 0). Each release is one transaction guarded by
 * conditions, so concurrent callers (polling clients, claims) can't double-release.
 *
 * Never throws: a failure to release one claim is logged and skipped so that
 * GET /state and POST /claim keep working.
 */
export async function releaseExpiredClaims(now = Date.now()) {
  let expired;
  try {
    expired = await scanAll(
      "deliveries",
      (d) => d.status === "CLAIMED" && typeof d.expiresAt === "number" && d.expiresAt < now
    );
  } catch (err) {
    console.error("releaseExpiredClaims scan failed", err?.name, err?.message);
    return { released: 0 };
  }

  let released = 0;
  for (const stale of expired) {
    try {
      const didRelease = await retryOnConflict(() => releaseOne(stale.deliveryId, now), { tries: 3 });
      if (didRelease) released++;
    } catch (err) {
      console.error("releaseExpiredClaims could not release", stale.deliveryId, err?.name, err?.message);
    }
  }
  return { released };
}

async function releaseOne(deliveryId, now) {
  const delivery = await getItem("deliveries", deliveryId);
  if (!delivery || delivery.status !== "CLAIMED" || !(delivery.expiresAt < now)) return false;

  const [donation, need] = await Promise.all([
    delivery.donationId ? getItem("donations", delivery.donationId) : null,
    delivery.needId ? getItem("needs", delivery.needId) : null,
  ]);

  const items = [
    {
      Update: {
        TableName: TABLES.deliveries,
        Key: { deliveryId },
        UpdateExpression: "SET #s = :expired, expiredAt = :now",
        ConditionExpression: "#s = :claimed AND expiresAt < :now",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":expired": "EXPIRED", ":claimed": "CLAIMED", ":now": now },
      },
    },
  ];

  // Only free the bundle if it is still held by *this* claim.
  if (donation && donation.claimId === deliveryId && donation.status === "CLAIMED") {
    items.push({
      Update: {
        TableName: TABLES.donations,
        Key: { donationId: donation.donationId },
        UpdateExpression: "SET #s = :available REMOVE claimedBy, claimId, expiresAt",
        ConditionExpression: "claimId = :cid AND #s = :claimed",
        ExpressionAttributeNames: { "#s": "status" },
        ExpressionAttributeValues: { ":available": "AVAILABLE", ":cid": deliveryId, ":claimed": "CLAIMED" },
      },
    });
  }

  if (need) {
    items.push(needUpdateItem(need, { qtyPromised: floor0((need.qtyPromised ?? 0) - (delivery.qty ?? 0)) }));
  }

  await transactWrite(items);
  return true;
}
