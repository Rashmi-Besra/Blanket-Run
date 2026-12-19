import { getItem, putItem } from "../db.mjs";
import { created, parseBody, HttpError } from "../utils/http.mjs";
import { newId } from "../utils/ids.mjs";
import {
  requireId,
  requireItem,
  requireQty,
  optionalString,
  optionalLatLng,
  requireString,
} from "../utils/validate.mjs";

/** POST /donations — a donor (or a coordinator for them) posts a bundle. */
export async function createDonation(event) {
  const body = parseBody(event);
  const donorId = requireId(body.donorId, "donor");
  const item = requireItem(body.item);
  const qty = requireQty(body.qty);

  const donor = await getItem("users", donorId);
  if (!donor || (donor.role !== "donor" && donor.role !== "volunteer")) {
    throw new HttpError(400, "We couldn't find that donor. Please register first.");
  }

  const pin = optionalLatLng(body.lat, body.lng) ?? optionalLatLng(donor.lat, donor.lng);
  if (!pin) throw new HttpError(400, "Please drop the pickup location pin on the map.");
  const city = body.city !== undefined ? requireString(body.city, "a city", { max: 60 }) : donor.city;
  if (!city) throw new HttpError(400, "Please add a city.");

  const now = Date.now();
  const donation = {
    donationId: newId("d"),
    donorId,
    donorName: donor.name,
    donorPhone: donor.phone,
    city,
    item,
    qty,
    message: optionalString(body.message, "message", { max: 500 }),
    address: optionalString(body.address, "address", { max: 300 }) ?? donor.address,
    pickupWindow: optionalString(body.pickupWindow, "pickup window", { max: 100 }),
    status: "AVAILABLE",
    lat: pin.lat,
    lng: pin.lng,
    createdAt: now,
    updatedAt: now,
  };

  await putItem("donations", donation, "attribute_not_exists(donationId)");
  return created({ donation });
}
