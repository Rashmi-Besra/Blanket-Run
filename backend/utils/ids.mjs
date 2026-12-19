import { randomUUID } from "node:crypto";

/** Short, prefixed, collision-safe IDs such as n_3f9a1c2b7d4e. */
export function newId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}
