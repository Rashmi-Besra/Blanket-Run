export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Requested-With",
  "Access-Control-Max-Age": "600",
};

/** An error whose message is safe to show to the user as-is. */
export class HttpError extends Error {
  constructor(statusCode, message, extra = {}) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.extra = extra;
  }
}

export function json(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
    body: JSON.stringify(body),
  };
}

export const ok = (body) => json(200, body);
export const created = (body) => json(201, body);

export function parseBody(event) {
  if (!event?.body) return {};
  let text = event.body;
  if (event.isBase64Encoded) text = Buffer.from(text, "base64").toString("utf8");
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed;
  } catch {
    throw new HttpError(400, "We couldn't read that request. Please send valid JSON.");
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
