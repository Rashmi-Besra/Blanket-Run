import { TABLES, isConflictError } from "../db.mjs";
import { HttpError, sleep } from "./http.mjs";

/**
 * Runs `attempt` (which must re-read whatever it depends on, then write with
 * conditions) and retries it when DynamoDB reports a conflict. After the last
 * try a friendly 409 is thrown instead of a raw AWS error.
 */
export async function retryOnConflict(attempt, { tries = 4, message } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await attempt(i);
    } catch (err) {
      if (!isConflictError(err)) throw err;
      if (i >= tries) {
        throw new HttpError(
          409,
          message || "Someone else updated this at the same moment. Please refresh and try again."
        );
      }
      await sleep(15 * i + Math.floor(Math.random() * 25));
    }
  }
}

/**
 * TransactWrite "Update" for a Need guarded by optimistic concurrency:
 * applies `changes` (plain field -> value), bumps version, and only succeeds
 * if the version is still the one we read.
 */
export function needUpdateItem(need, changes, { extraCondition, extraValues = {}, extraNames = {} } = {}) {
  const names = { "#version": "version", ...extraNames };
  const values = { ":readVersion": need.version, ":newVersion": need.version + 1, ...extraValues };
  const sets = ["#version = :newVersion"];
  Object.entries(changes).forEach(([field, value], i) => {
    names[`#c${i}`] = field;
    values[`:c${i}`] = value;
    sets.push(`#c${i} = :c${i}`);
  });
  sets.push("#updatedAt = :updatedAt");
  names["#updatedAt"] = "updatedAt";
  values[":updatedAt"] = Date.now();
  return {
    Update: {
      TableName: TABLES.needs,
      Key: { needId: need.needId },
      UpdateExpression: `SET ${sets.join(", ")}`,
      ConditionExpression: `#version = :readVersion${extraCondition ? ` AND (${extraCondition})` : ""}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    },
  };
}

export const floor0 = (n) => Math.max(0, Number(n) || 0);
export const remainingOf = (need) => floor0((need?.qty ?? 0) - (need?.qtyPromised ?? 0));
