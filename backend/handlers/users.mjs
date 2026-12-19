import { putItem } from "../db.mjs";
import { created, parseBody, HttpError } from "../utils/http.mjs";
import { newId } from "../utils/ids.mjs";
import { ROLES, requireString, optionalString, requireLatLng } from "../utils/validate.mjs";

const PREFIX = { shelter: "u_s", donor: "u_d", volunteer: "u_v" };

/** POST /users — register a shelter, donor or volunteer with a map pin. */
export async function createUser(event) {
  const body = parseBody(event);

  const role = typeof body.role === "string" ? body.role.trim().toLowerCase() : "";
  if (!ROLES.includes(role)) {
    throw new HttpError(400, "Please choose whether you're a shelter, donor or volunteer.");
  }

  const now = Date.now();
  const { lat, lng } = requireLatLng(body.lat, body.lng);
  const user = {
    userId: newId(PREFIX[role]),
    role,
    name: requireString(body.name, "a name", { max: 120 }),
    phone: optionalString(body.phone, "phone", { max: 30 }),
    city: requireString(body.city, "a city", { max: 60 }),
    address: optionalString(body.address, "address", { max: 300 }),
    contactPerson: optionalString(body.contactPerson, "contact person", { max: 120 }),
    lat,
    lng,
    createdAt: now,
    updatedAt: now,
  };

  await putItem("users", user, "attribute_not_exists(userId)");
  return created({ user });
}
