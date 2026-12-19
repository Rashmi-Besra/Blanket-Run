import { TABLES, getItem, scanAll, transactWrite, update } from "../db.mjs";
import { ok, parseBody, HttpError } from "../utils/http.mjs";
import { requireId, sameCity } from "../utils/validate.mjs";
import { retryOnConflict, needUpdateItem, remainingOf, floor0 } from "../utils/tx.mjs";
import { claimCore, isDemoClaimId } from "./claim.mjs";

export const CHAOS_ATTEMPTS = 20;
const HOLDING = ["CLAIMED", "PICKED_UP", "DELIVERED"];

/**
 * POST /chaos  Body: { donationId, needId }
 * Fires 20 simultaneous claims (20 volunteers, 20 claim IDs) at ONE bundle,
 * then reads the bundle back from DynamoDB to prove there is exactly one owner.
 */
export async function runChaos(event) {
  const body = parseBody(event);
  const donationId = requireId(body.donationId, "bundle");
  const needId = requireId(body.needId, "shelter request");

  const [donation, need] = await Promise.all([getItem("donations", donationId), getItem("needs", needId)]);
  if (!donation) throw new HttpError(404, "We couldn't find that bundle.");
  if (!need) throw new HttpError(404, "We couldn't find that shelter request.");
  if (!sameCity(donation.city, need.city) || donation.item !== need.item) {
    throw new HttpError(400, "Pick a bundle and a shelter request for the same item in the same city.");
  }
  if (donation.status !== "AVAILABLE") {
    throw new HttpError(409, "This bundle is already claimed. Press reset to run Chaos Mode again.", {
      code: "NEEDS_RESET",
    });
  }
  if (need.status !== "OPEN" || remainingOf(need) < donation.qty) {
    throw new HttpError(
      409,
      `This shelter still needs ${remainingOf(need)}, which is less than the bundle's ${donation.qty}. Pick another request or reset.`,
      { code: "NEED_TOO_SMALL" }
    );
  }

  const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const started = Date.now();

  const results = await Promise.all(
    Array.from({ length: CHAOS_ATTEMPTS }, (_, i) => {
      const volunteerId = `chaos_vol_${String(i + 1).padStart(2, "0")}`;
      const claimId = `chaos_${runId}_${String(i + 1).padStart(2, "0")}`;
      return claimCore(
        { claimId, needId, volunteerId, donationId, location: { lat: need.lat, lng: need.lng } },
        { withAlternatives: false }
      )
        .then((res) => ({ volunteerId, claimId, statusCode: res.statusCode }))
        .catch((err) => ({
          volunteerId,
          claimId,
          statusCode: err instanceof HttpError ? err.statusCode : 500,
          reason: err instanceof HttpError ? err.message : "error",
        }));
    })
  );
  const durationMs = Date.now() - started;

  const winners = results.filter((r) => r.statusCode === 200);
  const rejected = results.length - winners.length;

  // Verify from the database, not from our own bookkeeping.
  const [after, holders] = await Promise.all([
    getItem("donations", donationId),
    scanAll("deliveries", (d) => d.donationId === donationId && HOLDING.includes(d.status)),
  ]);
  const doubleBookings = Math.max(0, holders.length - 1);
  const winner = winners[0] ?? null;

  return ok({
    attempts: CHAOS_ATTEMPTS,
    winners: winners.length,
    rejected,
    doubleBookings,
    verified:
      winners.length === 1 &&
      doubleBookings === 0 &&
      after?.status === "CLAIMED" &&
      after?.claimedBy === winner?.volunteerId,
    winner: winner ? { volunteerId: winner.volunteerId, claimId: winner.claimId } : null,
    donation: after
      ? { donationId, status: after.status, claimedBy: after.claimedBy ?? null, claimId: after.claimId ?? null }
      : null,
    rejectedBy: results
      .filter((r) => r.statusCode !== 200)
      .reduce((acc, r) => ({ ...acc, [r.statusCode]: (acc[r.statusCode] ?? 0) + 1 }), {}),
    runId,
    durationMs,
  });
}

/**
 * POST /chaos/reset  Body: { donationId }
 * Puts the bundle back to AVAILABLE, deletes its demo (chaos_ / test_) deliveries,
 * and gives their qty back to the need's qtyPromised so the demo can run again.
 * Refuses to touch a bundle held by a real volunteer.
 */
export async function resetChaos(event) {
  const body = parseBody(event);
  const donationId = requireId(body.donationId, "bundle");

  const donation = await getItem("donations", donationId);
  if (!donation) throw new HttpError(404, "We couldn't find that bundle.");
  if (donation.claimId && !isDemoClaimId(donation.claimId) && donation.status !== "AVAILABLE") {
    throw new HttpError(409, "A real volunteer has claimed this bundle, so it can't be reset.");
  }

  const demoDeliveries = await scanAll(
    "deliveries",
    (d) => d.donationId === donationId && isDemoClaimId(d.deliveryId)
  );

  let removed = 0;
  const skipped = [];
  for (const d of demoDeliveries) {
    if (d.status === "RECEIVED") {
      skipped.push(d.deliveryId); // already counted in stats; leave history intact
      continue;
    }
    await retryOnConflict(async () => {
      const fresh = await getItem("deliveries", d.deliveryId);
      if (!fresh) return;
      const items = [
        {
          Delete: {
            TableName: TABLES.deliveries,
            Key: { deliveryId: fresh.deliveryId },
            ConditionExpression: "#s = :s",
            ExpressionAttributeNames: { "#s": "status" },
            ExpressionAttributeValues: { ":s": fresh.status },
          },
        },
      ];
      if (HOLDING.includes(fresh.status)) {
        const need = await getItem("needs", fresh.needId);
        if (need) {
          items.push(needUpdateItem(need, { qtyPromised: floor0((need.qtyPromised ?? 0) - (fresh.qty ?? 0)) }));
        }
      }
      await transactWrite(items);
      removed++;
    });
  }

  const values = {
    ":available": "AVAILABLE",
    ":chaos": "chaos_",
    ":test": "test_",
    ":now": Date.now(),
  };
  let set = "SET #s = :available, updatedAt = :now";
  let remove = "REMOVE claimedBy, claimId, expiresAt, claimedAt, pickedUpAt";
  if (typeof donation.originalQty === "number") {
    set += ", qty = :orig";
    values[":orig"] = donation.originalQty;
    remove += ", originalQty";
  }

  let after;
  try {
    after = await update({
      TableName: TABLES.donations,
      Key: { donationId },
      UpdateExpression: `${set} ${remove}`,
      ConditionExpression:
        "attribute_exists(donationId) AND (attribute_not_exists(claimId) OR begins_with(claimId, :chaos) OR begins_with(claimId, :test))",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: values,
    });
  } catch (err) {
    if (err?.name === "ConditionalCheckFailedException") {
      throw new HttpError(409, "A real volunteer claimed this bundle just now, so it can't be reset.");
    }
    throw err;
  }

  return ok({ reset: true, donation: after, deliveriesRemoved: removed, skippedReceived: skipped });
}
