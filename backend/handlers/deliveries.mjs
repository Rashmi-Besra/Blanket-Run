import { TABLES, getItem, transactWrite, update, statsAddTransactItem, cityStatKey } from "../db.mjs";
import { ok, parseBody, HttpError } from "../utils/http.mjs";
import { requireId, requireQty } from "../utils/validate.mjs";
import { retryOnConflict, needUpdateItem, floor0 } from "../utils/tx.mjs";

const STATUS_MESSAGES = {
  CLAIMED: "This bundle hasn't been picked up yet.",
  PICKED_UP: "This bundle is on its way but hasn't been marked delivered yet.",
  DELIVERED: "This delivery is already marked delivered.",
  RECEIVED: "This delivery has already been received by the shelter.",
  EXPIRED: "This claim expired after 2 hours and the bundle was released. Please claim again.",
  CANCELLED: "This delivery was cancelled.",
};

async function loadDelivery(id) {
  const delivery = await getItem("deliveries", id);
  if (!delivery) throw new HttpError(404, "We couldn't find that delivery.");
  return delivery;
}

function requireVolunteer(delivery, volunteerId, action) {
  if (delivery.volunteerId !== volunteerId) {
    throw new HttpError(403, `Only the volunteer who claimed this bundle can mark it ${action}.`);
  }
}

/**
 * POST /deliveries/{id}/pickup  Body: { volunteerId, correctedQty? }
 * correctedQty lets the volunteer fix the count if real stock was lower than listed.
 */
export async function pickup(event, deliveryId) {
  const body = parseBody(event);
  const volunteerId = requireId(body.volunteerId, "volunteer");
  const correctedQty =
    body.correctedQty === undefined || body.correctedQty === null || body.correctedQty === ""
      ? null
      : requireQty(body.correctedQty, "a corrected count");

  return retryOnConflict(async () => {
    const delivery = await loadDelivery(deliveryId);
    requireVolunteer(delivery, volunteerId, "picked up");

    if (delivery.status === "PICKED_UP" && correctedQty === null) {
      return ok({ delivery, idempotent: true });
    }
    if (delivery.status !== "CLAIMED") throw new HttpError(409, STATUS_MESSAGES[delivery.status] ?? "This delivery can't be picked up now.");

    if (correctedQty !== null && correctedQty > delivery.qty) {
      throw new HttpError(
        400,
        `You can only lower the count at pickup. Take the ${delivery.qty} that were claimed; the donor can post the rest as a new bundle.`
      );
    }
    const newQty = correctedQty ?? delivery.qty;
    const diff = delivery.qty - newQty;
    const now = Date.now();

    const deliveryValues = { ":picked": "PICKED_UP", ":claimed": "CLAIMED", ":vol": volunteerId, ":now": now, ":qty": newQty };
    let deliverySet = "SET #s = :picked, pickedUpAt = :now, updatedAt = :now, qty = :qty";
    if (diff > 0) {
      deliverySet += ", originalQty = if_not_exists(originalQty, :orig)";
      deliveryValues[":orig"] = delivery.qty;
    }

    const items = [
      {
        Update: {
          TableName: TABLES.deliveries,
          Key: { deliveryId },
          UpdateExpression: deliverySet,
          ConditionExpression: "#s = :claimed AND volunteerId = :vol",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: deliveryValues,
        },
      },
    ];

    const donation = await getItem("donations", delivery.donationId);
    if (donation && donation.claimId === deliveryId) {
      const values = { ":picked": "PICKED_UP", ":cid": deliveryId, ":now": now, ":qty": newQty };
      let set = "SET #s = :picked, pickedUpAt = :now, updatedAt = :now, qty = :qty";
      if (diff > 0) {
        set += ", originalQty = if_not_exists(originalQty, :orig)";
        values[":orig"] = donation.qty;
      }
      items.push({
        Update: {
          TableName: TABLES.donations,
          Key: { donationId: donation.donationId },
          UpdateExpression: set,
          ConditionExpression: "claimId = :cid",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: values,
        },
      });
    }

    if (diff > 0) {
      const need = await getItem("needs", delivery.needId);
      if (need) items.push(needUpdateItem(need, { qtyPromised: floor0((need.qtyPromised ?? 0) - diff) }));
    }

    await transactWrite(items);
    return ok({
      delivery: {
        ...delivery,
        status: "PICKED_UP",
        pickedUpAt: now,
        updatedAt: now,
        qty: newQty,
        ...(diff > 0 ? { originalQty: delivery.originalQty ?? delivery.qty } : {}),
      },
      qtyCorrectedBy: diff,
    });
  });
}

/** POST /deliveries/{id}/deliver  Body: { volunteerId } */
export async function deliver(event, deliveryId) {
  const body = parseBody(event);
  const volunteerId = requireId(body.volunteerId, "volunteer");

  const delivery = await loadDelivery(deliveryId);
  requireVolunteer(delivery, volunteerId, "delivered");
  if (delivery.status === "DELIVERED") return ok({ delivery, idempotent: true });
  if (delivery.status === "CLAIMED") throw new HttpError(409, "Please tap \"Picked up\" first, then \"Delivered\" at the shelter.");
  if (delivery.status !== "PICKED_UP") throw new HttpError(409, STATUS_MESSAGES[delivery.status] ?? "This delivery can't be marked delivered now.");

  const now = Date.now();
  try {
    const updated = await update({
      TableName: TABLES.deliveries,
      Key: { deliveryId },
      UpdateExpression: "SET #s = :delivered, deliveredAt = :now, updatedAt = :now",
      ConditionExpression: "#s = :picked AND volunteerId = :vol",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":delivered": "DELIVERED", ":picked": "PICKED_UP", ":vol": volunteerId, ":now": now },
    });
    return ok({ delivery: updated });
  } catch (err) {
    if (err?.name === "ConditionalCheckFailedException") {
      const latest = await loadDelivery(deliveryId);
      if (latest.status === "DELIVERED") return ok({ delivery: latest, idempotent: true });
      throw new HttpError(409, STATUS_MESSAGES[latest.status] ?? "This delivery changed a moment ago. Please refresh.");
    }
    throw err;
  }
}

/**
 * POST /deliveries/{id}/receive  Body: { shelterId }
 * One transaction: delivery RECEIVED, donation DELIVERED, need reduced (FULFILLED at 0),
 * and the GLOBAL + city delivered counters.
 */
export async function receive(event, deliveryId) {
  const body = parseBody(event);
  const shelterId = requireId(body.shelterId, "shelter");

  return retryOnConflict(async () => {
    const delivery = await loadDelivery(deliveryId);
    const need = await getItem("needs", delivery.needId);
    if (!need) throw new HttpError(404, "We couldn't find the shelter request for this delivery.");
    if (need.shelterId !== shelterId) {
      throw new HttpError(403, "Only the shelter receiving this delivery can confirm it.");
    }
    if (delivery.status === "RECEIVED") return ok({ delivery, need, idempotent: true });
    if (delivery.status !== "DELIVERED") {
      throw new HttpError(
        409,
        delivery.status === "PICKED_UP" || delivery.status === "CLAIMED"
          ? "The volunteer hasn't marked this delivered yet."
          : STATUS_MESSAGES[delivery.status] ?? "This delivery can't be received now."
      );
    }

    const qty = delivery.qty ?? 0;
    const newQty = floor0((need.qty ?? 0) - qty);
    const changes = { qty: newQty, qtyPromised: floor0((need.qtyPromised ?? 0) - qty) };
    if (newQty <= 0 && need.status === "OPEN") changes.status = "FULFILLED";
    const now = Date.now();

    const items = [
      {
        Update: {
          TableName: TABLES.deliveries,
          Key: { deliveryId },
          UpdateExpression: "SET #s = :received, receivedAt = :now, updatedAt = :now",
          ConditionExpression: "#s = :delivered",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: { ":received": "RECEIVED", ":delivered": "DELIVERED", ":now": now },
        },
      },
      needUpdateItem(need, changes),
      statsAddTransactItem("GLOBAL", { deliveredQty: qty, deliveredCount: 1 }),
    ];
    if (need.city) items.push(statsAddTransactItem(cityStatKey(need.city), { deliveredQty: qty, deliveredCount: 1 }));

    const donation = delivery.donationId ? await getItem("donations", delivery.donationId) : null;
    if (donation) {
      items.push({
        Update: {
          TableName: TABLES.donations,
          Key: { donationId: donation.donationId },
          UpdateExpression: "SET #s = :delivered, deliveredAt = :now, updatedAt = :now",
          ConditionExpression: "attribute_exists(donationId)",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: { ":delivered": "DELIVERED", ":now": now },
        },
      });
    }

    await transactWrite(items);
    const updatedNeed = { ...need, ...changes, version: need.version + 1 };
    return ok({
      delivery: { ...delivery, status: "RECEIVED", receivedAt: now, updatedAt: now },
      need: { ...updatedNeed, remaining: floor0(updatedNeed.qty - updatedNeed.qtyPromised) },
      fulfilled: updatedNeed.status === "FULFILLED",
    });
  });
}
