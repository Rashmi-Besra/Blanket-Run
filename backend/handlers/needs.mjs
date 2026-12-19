import { TABLES, getItem, putItem, scanAll, update, ddb } from "../db.mjs";
import { UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ok, created, parseBody, HttpError } from "../utils/http.mjs";
import { newId } from "../utils/ids.mjs";
import {
  requireId,
  requireItem,
  requireQty,
  optionalUrgency,
  optionalString,
  optionalLatLng,
  requireString,
} from "../utils/validate.mjs";
import { needUpdateItem, remainingOf } from "../utils/tx.mjs";

/** POST /needs — a shelter posts what it needs. */
export async function createNeed(event) {
  const body = parseBody(event);
  const shelterId = requireId(body.shelterId, "shelter");
  const item = requireItem(body.item);
  const qty = requireQty(body.qty);

  const shelter = await getItem("users", shelterId);
  if (!shelter || shelter.role !== "shelter") {
    throw new HttpError(400, "We couldn't find that shelter. Please register the shelter first.");
  }

  // Location and city default to the shelter's registered pin if not sent.
  const pin = optionalLatLng(body.lat, body.lng) ?? optionalLatLng(shelter.lat, shelter.lng);
  if (!pin) throw new HttpError(400, "Please drop the shelter's location pin on the map.");
  const city = body.city !== undefined ? requireString(body.city, "a city", { max: 60 }) : shelter.city;
  if (!city) throw new HttpError(400, "Please add a city.");

  const now = Date.now();
  const need = {
    needId: newId("n"),
    shelterId,
    shelterName: shelter.name,
    city,
    item,
    qty,
    qtyPromised: 0,
    urgency: optionalUrgency(body.urgency),
    message: optionalString(body.message, "message", { max: 500 }),
    deadline: optionalString(body.deadline, "deadline", { max: 40 }),
    status: "OPEN",
    version: 1,
    lat: pin.lat,
    lng: pin.lng,
    createdAt: now,
    updatedAt: now,
  };

  await putItem("needs", need, "attribute_not_exists(needId)");
  return created({ need: { ...need, remaining: remainingOf(need) } });
}

/**
 * PUT /needs/{id} — shelter edits a need with optimistic concurrency.
 * Body: { version, qty?, urgency?, message?, status?: "OPEN" | "CANCELLED", shelterId? }
 */
export async function updateNeed(event, needId) {
  const body = parseBody(event);

  const version = typeof body.version === "string" ? Number(body.version) : body.version;
  if (!Number.isInteger(version) || version < 1) {
    throw new HttpError(400, "Please refresh the page and try again (missing version).");
  }

  const need = await getItem("needs", needId);
  if (!need) throw new HttpError(404, "We couldn't find that request. It may have been removed.");

  if (body.shelterId !== undefined && body.shelterId !== need.shelterId) {
    throw new HttpError(403, "Only the shelter that posted this request can change it.");
  }
  if (need.status === "FULFILLED") {
    throw new HttpError(409, "This request is already fulfilled. Please post a new one instead.", { need });
  }
  if (need.version !== version) {
    throw new HttpError(
      409,
      "This request was changed by someone else (or a volunteer just claimed for it). Here's the latest version, please check and try again.",
      { code: "VERSION_MISMATCH", need: { ...need, remaining: remainingOf(need) } }
    );
  }

  const changes = {};
  if (body.qty !== undefined) changes.qty = requireQty(body.qty);
  if (body.urgency !== undefined) changes.urgency = optionalUrgency(body.urgency);
  if (body.message !== undefined) changes.message = optionalString(body.message, "message", { max: 500 }) ?? "";
  if (body.status !== undefined) {
    const s = String(body.status).trim().toUpperCase();
    if (s !== "OPEN" && s !== "CANCELLED") {
      throw new HttpError(400, "A request can only be reopened or cancelled here.");
    }
    changes.status = s;
  }
  if (Object.keys(changes).length === 0) {
    throw new HttpError(400, "Nothing to change. Update the quantity, urgency, message or status.");
  }

  let updated;
  try {
    updated = await update(needUpdateItem(need, changes).Update);
  } catch (err) {
    if (err?.name === "ConditionalCheckFailedException") {
      const latest = await getItem("needs", needId);
      throw new HttpError(
        409,
        "This request changed a moment ago. Here's the latest version, please check and try again.",
        { code: "VERSION_MISMATCH", need: latest ? { ...latest, remaining: remainingOf(latest) } : null }
      );
    }
    throw err;
  }

  // If volunteers are already carrying more than is now wanted, flag their deliveries.
  let flagged = 0;
  const reason =
    updated.status === "CANCELLED"
      ? "CANCELLED"
      : updated.qty < (updated.qtyPromised ?? 0)
        ? "QTY_REDUCED"
        : null;
  if (reason) flagged = await flagActiveDeliveries(needId, reason);

  return ok({ need: { ...updated, remaining: remainingOf(updated) }, reroutedDeliveries: flagged });
}

async function flagActiveDeliveries(needId, reason) {
  const active = await scanAll(
    "deliveries",
    (d) => d.needId === needId && (d.status === "CLAIMED" || d.status === "PICKED_UP")
  );
  const results = await Promise.allSettled(
    active.map((d) =>
      ddb.send(
        new UpdateCommand({
          TableName: TABLES.deliveries,
          Key: { deliveryId: d.deliveryId },
          UpdateExpression: "SET needsReroute = :t, rerouteReason = :r, updatedAt = :now",
          ConditionExpression: "needId = :nid AND #s IN (:c, :p)",
          ExpressionAttributeNames: { "#s": "status" },
          ExpressionAttributeValues: {
            ":t": true,
            ":r": reason,
            ":now": Date.now(),
            ":nid": needId,
            ":c": "CLAIMED",
            ":p": "PICKED_UP",
          },
        })
      )
    )
  );
  return results.filter((r) => r.status === "fulfilled").length;
}
