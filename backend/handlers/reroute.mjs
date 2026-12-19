import { TABLES, getItem, scanAll, transactWrite } from "../db.mjs";
import { ok, parseBody, HttpError } from "../utils/http.mjs";
import { sortByDistance } from "../utils/geo.mjs";
import { requireId, optionalLatLng, sameCity } from "../utils/validate.mjs";
import { retryOnConflict, needUpdateItem, remainingOf, floor0 } from "../utils/tx.mjs";

const ACTIVE = ["CLAIMED", "PICKED_UP"];

async function loadContext(deliveryId) {
  const delivery = await getItem("deliveries", deliveryId);
  if (!delivery) throw new HttpError(404, "We couldn't find that delivery.");
  const [need, donation] = await Promise.all([
    delivery.needId ? getItem("needs", delivery.needId) : null,
    delivery.donationId ? getItem("donations", delivery.donationId) : null,
  ]);
  return {
    delivery,
    need,
    donation,
    city: delivery.city ?? donation?.city ?? need?.city,
    item: delivery.item ?? donation?.item ?? need?.item,
  };
}

/**
 * GET /deliveries/{id}/reroute?lat=..&lng=..
 * Other OPEN needs in the same city for the same item with unmet qty, nearest first
 * from the volunteer (or, if no location is sent, from where the bundle currently is).
 */
export async function getRerouteOptions(event, deliveryId) {
  const { delivery, need, donation, city, item } = await loadContext(deliveryId);
  const q = event.queryStringParameters ?? {};

  let origin = optionalLatLng(q.lat, q.lng);
  if (!origin) {
    const where =
      delivery.status === "PICKED_UP"
        ? need ?? delivery.dropoff
        : donation ?? delivery.pickup ?? need;
    origin = where ? { lat: where.lat, lng: where.lng } : null;
  }

  const options = await scanAll(
    "needs",
    (n) =>
      n.status === "OPEN" &&
      n.needId !== delivery.needId &&
      sameCity(n.city, city) &&
      n.item === item &&
      remainingOf(n) > 0
  );

  return ok({
    delivery,
    currentNeed: need ? { ...need, remaining: remainingOf(need) } : null,
    options: sortByDistance(options, origin).map((n) => ({
      ...n,
      remaining: remainingOf(n),
      canTakeAll: remainingOf(n) >= (delivery.qty ?? 0),
    })),
  });
}

/**
 * POST /deliveries/{id}/reroute  Body: { newNeedId, volunteerId }
 * Moves the delivery to another shelter in one transaction, fixing both needs' qtyPromised.
 */
export async function reroute(event, deliveryId) {
  const body = parseBody(event);
  const newNeedId = requireId(body.newNeedId, "new shelter request");
  const volunteerId = requireId(body.volunteerId, "volunteer");

  return retryOnConflict(
    async () => {
      const { delivery, need: oldNeed, city, item } = await loadContext(deliveryId);
      if (delivery.volunteerId !== volunteerId) {
        throw new HttpError(403, "Only the volunteer carrying this bundle can reroute it.");
      }
      if (!ACTIVE.includes(delivery.status)) {
        throw new HttpError(409, "This delivery can't be rerouted any more.");
      }
      if (newNeedId === delivery.needId) {
        throw new HttpError(400, "That's the shelter you're already heading to.");
      }

      const newNeed = await getItem("needs", newNeedId);
      if (!newNeed) throw new HttpError(404, "We couldn't find that shelter request.");
      if (newNeed.status !== "OPEN") throw new HttpError(409, "That shelter's request just closed. Please pick another.");
      if (!sameCity(newNeed.city, city) || newNeed.item !== item) {
        throw new HttpError(400, "That shelter needs a different item or is in another city.");
      }
      const qty = delivery.qty ?? 0;
      if (remainingOf(newNeed) < qty) {
        throw new HttpError(
          409,
          `That shelter now needs only ${remainingOf(newNeed)}, but you're carrying ${qty}. Please pick another shelter.`
        );
      }

      const now = Date.now();
      const items = [
        {
          Update: {
            TableName: TABLES.deliveries,
            Key: { deliveryId },
            UpdateExpression:
              "SET needId = :newNeed, shelterId = :shelter, dropoff = :dropoff, needsReroute = :f, " +
              "needVersionAtClaim = :nv, reroutedAt = :now, updatedAt = :now, " +
              "rerouteHistory = list_append(if_not_exists(rerouteHistory, :empty), :entry) REMOVE rerouteReason",
            ConditionExpression: "needId = :oldNeed AND volunteerId = :vol AND #s IN (:c, :p)",
            ExpressionAttributeNames: { "#s": "status" },
            ExpressionAttributeValues: {
              ":newNeed": newNeedId,
              ":oldNeed": delivery.needId,
              ":shelter": newNeed.shelterId,
              ":dropoff": { lat: newNeed.lat, lng: newNeed.lng },
              ":f": false,
              ":nv": newNeed.version,
              ":now": now,
              ":empty": [],
              ":entry": [{ from: delivery.needId, to: newNeedId, at: now, reason: delivery.rerouteReason ?? "MANUAL" }],
              ":vol": volunteerId,
              ":c": "CLAIMED",
              ":p": "PICKED_UP",
            },
          },
        },
        needUpdateItem(
          newNeed,
          { qtyPromised: (newNeed.qtyPromised ?? 0) + qty },
          { extraCondition: "#needStatus = :open", extraNames: { "#needStatus": "status" }, extraValues: { ":open": "OPEN" } }
        ),
      ];
      if (oldNeed) {
        items.push(needUpdateItem(oldNeed, { qtyPromised: floor0((oldNeed.qtyPromised ?? 0) - qty) }));
      }

      await transactWrite(items);

      const { rerouteReason, ...rest } = delivery;
      return ok({
        delivery: {
          ...rest,
          needId: newNeedId,
          shelterId: newNeed.shelterId,
          dropoff: { lat: newNeed.lat, lng: newNeed.lng },
          needsReroute: false,
          needVersionAtClaim: newNeed.version,
          reroutedAt: now,
          updatedAt: now,
        },
        newNeed: { ...newNeed, qtyPromised: (newNeed.qtyPromised ?? 0) + qty, version: newNeed.version + 1 },
      });
    },
    { message: "Those shelters changed at the same moment. Please refresh the options and try again." }
  );
}
