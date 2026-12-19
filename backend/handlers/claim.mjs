import { TABLES, getItem, scanAll, transactWrite, bumpStats, cancellationCodes } from "../db.mjs";
import { ok, parseBody, HttpError } from "../utils/http.mjs";
import { releaseExpiredClaims } from "../utils/expiry.mjs";
import { sortByDistance } from "../utils/geo.mjs";
import { requireId, optionalLatLng, sameCity } from "../utils/validate.mjs";
import { needUpdateItem, remainingOf } from "../utils/tx.mjs";
import { findAlternatives } from "../utils/alternatives.mjs";

export const MAX_CLAIM_TRIES = 3;
export const CLAIM_TTL_MS = Math.max(1, Number(process.env.CLAIM_TTL_MINUTES) || 120) * 60 * 1000;
export const JUST_TAKEN = "Just taken, try these instead";

/** Claim IDs used by Chaos Mode and the concurrency test; /chaos/reset may clean these up. */
export const isDemoClaimId = (id) => typeof id === "string" && (id.startsWith("chaos_") || id.startsWith("test_"));

/** POST /claim */
export async function claimHandler(event) {
  return claimCore(parseBody(event));
}

/**
 * The heart of Blanket Run. Atomic and idempotent.
 *
 * input: { claimId, needId, volunteerId, location: { lat, lng }, donationId? }
 * Returns a 200 response, or throws HttpError (404 / 409 with alternatives).
 *
 * options.withAlternatives=false skips the alternatives lookup on failure (Chaos Mode).
 */
export async function claimCore(input, { withAlternatives = true } = {}) {
  const claimId = requireId(input?.claimId, "claim ID");
  const needId = requireId(input?.needId, "shelter request");
  const volunteerId = requireId(input?.volunteerId, "volunteer");
  const pinnedDonationId = input?.donationId ? requireId(input.donationId, "bundle") : null;
  let origin = optionalLatLng(input?.location?.lat, input?.location?.lng);

  // Step 1: idempotency. A double tap or a retry returns the original result.
  const existing = await getItem("deliveries", claimId);
  if (existing) return ok({ delivery: existing, idempotent: true });

  let statsCity = null;
  try {
    // Step 2: free up anything whose 2-hour hold has lapsed.
    await releaseExpiredClaims();

    // Step 3: the need must be open with something still unpromised.
    let need = await getItem("needs", needId);
    if (!need) throw new HttpError(404, "We couldn't find that shelter request. It may have been removed.");
    statsCity = need.city;
    if (!origin) origin = { lat: need.lat, lng: need.lng };

    const failWith = async (status, message, code) => {
      const extra = { code };
      if (withAlternatives) {
        extra.alternatives = await findAlternatives({
          city: need.city,
          item: need.item,
          origin,
          excludeNeedId: need.needId,
          excludeDonationId: pinnedDonationId,
        });
      }
      return new HttpError(status, message, extra);
    };

    if (need.status !== "OPEN") {
      throw await failWith(409, "This shelter's request is no longer open. Try one of these instead.", "NEED_CLOSED");
    }
    if (remainingOf(need) <= 0) {
      throw await failWith(409, "This shelter already has enough on the way. Try one of these instead.", "NEED_COVERED");
    }

    // Step 4: candidate bundles.
    let candidates;
    if (pinnedDonationId) {
      const pinned = await getItem("donations", pinnedDonationId);
      if (!pinned) throw new HttpError(404, "We couldn't find that bundle. It may have been removed.");
      if (!sameCity(pinned.city, need.city) || pinned.item !== need.item) {
        throw new HttpError(400, "That bundle doesn't match this shelter's request (different city or item).");
      }
      if (pinned.status !== "AVAILABLE") throw await failWith(409, JUST_TAKEN, "JUST_TAKEN");
      if (pinned.qty > remainingOf(need)) {
        throw await failWith(
          409,
          "That bundle is bigger than what this shelter still needs. Try one of these instead.",
          "BUNDLE_TOO_BIG"
        );
      }
      candidates = [pinned];
    } else {
      const remaining = remainingOf(need);
      const pool = await scanAll(
        "donations",
        (d) =>
          d.status === "AVAILABLE" &&
          sameCity(d.city, need.city) &&
          d.item === need.item &&
          d.qty <= remaining
      );
      candidates = sortByDistance(pool, origin);
      if (candidates.length === 0) {
        throw await failWith(
          404,
          "No matching bundle is available nearby yet. We'll show it here as soon as a donor posts one.",
          "NO_MATCH"
        );
      }
    }

    // Steps 5 and 7: one all-or-nothing transaction per try.
    let idx = 0;
    for (let attempt = 1; attempt <= MAX_CLAIM_TRIES; attempt++) {
      // Skip bundles that no longer fit the (possibly re-read) remaining need.
      while (idx < candidates.length && candidates[idx].qty > remainingOf(need)) {
        if (pinnedDonationId) break;
        idx++;
      }
      if (idx >= candidates.length || candidates[idx].qty > remainingOf(need)) break;

      const donation = candidates[idx];
      const now = Date.now();
      const expiresAt = now + CLAIM_TTL_MS;
      const delivery = {
        deliveryId: claimId,
        needId: need.needId,
        donationId: donation.donationId,
        volunteerId,
        shelterId: need.shelterId,
        donorId: donation.donorId,
        city: need.city,
        item: need.item,
        qty: donation.qty,
        status: "CLAIMED",
        needVersionAtClaim: need.version,
        needsReroute: false,
        pickup: { lat: donation.lat, lng: donation.lng },
        dropoff: { lat: need.lat, lng: need.lng },
        expiresAt,
        createdAt: now,
        updatedAt: now,
        ...(isDemoClaimId(claimId) ? { demo: true } : {}),
      };

      try {
        await transactWrite([
          {
            Update: {
              TableName: TABLES.donations,
              Key: { donationId: donation.donationId },
              UpdateExpression:
                "SET #s = :claimed, claimedBy = :vol, claimId = :cid, expiresAt = :exp, claimedAt = :now, updatedAt = :now",
              ConditionExpression: "#s = :available",
              ExpressionAttributeNames: { "#s": "status" },
              ExpressionAttributeValues: {
                ":claimed": "CLAIMED",
                ":available": "AVAILABLE",
                ":vol": volunteerId,
                ":cid": claimId,
                ":exp": expiresAt,
                ":now": now,
              },
            },
          },
          // New qtyPromised is computed here; the version check catches anyone who changed it in between.
          needUpdateItem(
            need,
            { qtyPromised: (need.qtyPromised ?? 0) + donation.qty },
            { extraCondition: "#needStatus = :open", extraNames: { "#needStatus": "status" }, extraValues: { ":open": "OPEN" } }
          ),
          {
            Put: {
              TableName: TABLES.deliveries,
              Item: delivery,
              ConditionExpression: "attribute_not_exists(deliveryId)",
            },
          },
        ]);

        return ok({
          delivery,
          donation: { ...donation, status: "CLAIMED", claimedBy: volunteerId, claimId, expiresAt, distanceKm: undefined },
          need: {
            ...need,
            qtyPromised: (need.qtyPromised ?? 0) + donation.qty,
            version: need.version + 1,
            remaining: remainingOf(need) - donation.qty,
          },
          distanceKm: donation.distanceKm ?? null,
          attempts: attempt,
        });
      } catch (err) {
        if (err?.name !== "TransactionCanceledException") throw err;
        const codes = cancellationCodes(err); // [donation, need, delivery]

        // Same claimId raced in from a double tap: return whichever write won.
        if (codes[2] === "ConditionalCheckFailed") {
          const already = await getItem("deliveries", claimId);
          if (already) return ok({ delivery: already, idempotent: true });
        }

        await bumpStats(need.city, { conflictsPrevented: 1 });

        // Re-read the need; stop if it closed or filled up meanwhile.
        need = await getItem("needs", needId);
        if (!need || need.status !== "OPEN" || remainingOf(need) <= 0) break;

        // Retry the same bundle only if it is genuinely still free; otherwise move on.
        const fresh = await getItem("donations", donation.donationId);
        const stillFree = fresh && fresh.status === "AVAILABLE" && fresh.qty <= remainingOf(need);
        if (stillFree) {
          candidates[idx] = { ...fresh, distanceKm: donation.distanceKm };
        } else if (pinnedDonationId) {
          break; // Pinned (Chaos Mode): never spread to other bundles.
        } else {
          idx++;
        }
      }
    }

    if (!need) throw new HttpError(404, "That shelter request was removed a moment ago.");
    throw await failWith(409, JUST_TAKEN, "JUST_TAKEN");
  } finally {
    // Step 6: count every real attempt (idempotent replays are not new attempts).
    await bumpStats(statsCity, { claimAttempts: 1 });
  }
}
