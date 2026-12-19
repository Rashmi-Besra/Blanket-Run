import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { ok, parseBody, HttpError } from "../utils/http.mjs";
import { ITEMS, MAX_QTY } from "../utils/validate.mjs";

export const BEDROCK_MODEL_ID = process.env.BEDROCK_MODEL_ID || "amazon.nova-micro-v1:0";
const BEDROCK_REGION = process.env.BEDROCK_REGION || process.env.AWS_REGION || "ap-south-1";
const FALLBACK_MESSAGE = "We couldn't read that message automatically. Please fill in the form instead.";

let client;
const bedrock = () => (client ??= new BedrockRuntimeClient({ region: BEDROCK_REGION, maxAttempts: 2 }));

function systemPrompt(today) {
  return `You turn messages from homeless shelters in India into structured requests for winter gear.
Messages may be in Hindi (Devanagari), English, or Hinglish (Hindi in Latin script mixed with English).
Today's date is ${today} (Asia/Kolkata).

Respond with ONE JSON object and nothing else: no prose, no markdown, no code fences.
Schema:
{"items":[{"item":"blankets|jackets|sweaters|other","minQty":number|null,"maxQty":number|null}],"urgency":"normal|urgent","deadline":"YYYY-MM-DD"|null,"notes":string}

Rules:
- item must be exactly one of: blankets, jackets, sweaters, other.
  kambal/kambal/razai/रजाई/कंबल/blanket/quilt -> blankets; jacket/jackets/coat/जैकेट -> jackets;
  sweater/swetar/jersey/स्वेटर/cardigan -> sweaters; anything else (caps, socks, gloves, shawls, mufflers) -> other.
- One entry per distinct item. A range like "20-25" means minQty 20, maxQty 25. A single number n means minQty n and maxQty n.
  No number given means minQty null and maxQty null. Never invent numbers.
- deadline: resolve relative words from today's date: aaj/today/आज = today, kal/kal tak/tomorrow/कल = tomorrow,
  parso/परसों = day after tomorrow, "is hafte" = the coming Sunday. If no time is mentioned, null.
- urgency is "urgent" if the deadline is within 2 days of today or the message says urgent, jaldi, turant, abhi, emergency, ASAP, zaroori, तुरंत, जल्दी; otherwise "normal".
- notes: one short English sentence with useful details that don't fit the fields (sizes like kids/children, number of people, reasons). Use "" if none.
- If the message asks for no winter gear at all, return {"items":[],"urgency":"normal","deadline":null,"notes":""}.`;
}

function todayInKolkata() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

/** Extracts the first JSON object from model output, tolerating stray fences or prose. */
export function extractJson(text) {
  if (typeof text !== "string") return null;
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const toQty = (v) => {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  return Math.min(MAX_QTY, Math.round(n));
};

/** Validates and normalises the model's JSON. Returns null if it isn't usable. */
export function normaliseParsed(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;

  const merged = new Map();
  for (const entry of raw.items) {
    if (!entry || typeof entry !== "object") continue;
    const name = String(entry.item ?? "").trim().toLowerCase();
    const item = ITEMS.includes(name) ? name : "other";
    let minQty = toQty(entry.minQty);
    let maxQty = toQty(entry.maxQty);
    if (minQty === null && maxQty !== null) minQty = maxQty;
    if (maxQty === null && minQty !== null) maxQty = minQty;
    if (minQty !== null && maxQty !== null && minQty > maxQty) [minQty, maxQty] = [maxQty, minQty];

    const prev = merged.get(item);
    if (!prev) merged.set(item, { item, minQty, maxQty });
    else {
      prev.minQty = prev.minQty === null ? minQty : minQty === null ? prev.minQty : prev.minQty + minQty;
      prev.maxQty = prev.maxQty === null ? maxQty : maxQty === null ? prev.maxQty : prev.maxQty + maxQty;
    }
  }
  const items = [...merged.values()];
  if (items.length === 0) return null;

  const urgency = String(raw.urgency ?? "").toLowerCase() === "urgent" ? "urgent" : "normal";
  const deadline =
    typeof raw.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.deadline) && !Number.isNaN(Date.parse(raw.deadline))
      ? raw.deadline
      : null;
  const notes = typeof raw.notes === "string" ? raw.notes.trim().slice(0, 300) : "";

  return { items, urgency, deadline, notes };
}

/**
 * POST /parse-need  Body: { text }
 * Turns a messy WhatsApp-style message into a draft the shelter confirms.
 * Any failure returns 422 so the UI falls back to manual entry.
 */
export async function parseNeed(event) {
  const body = parseBody(event);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) throw new HttpError(400, "Please paste the message you'd like us to read.");
  if (text.length > 1500) throw new HttpError(400, "That message is too long. Please paste under 1,500 characters.");

  let outputText;
  try {
    const res = await bedrock().send(
      new ConverseCommand({
        modelId: BEDROCK_MODEL_ID,
        system: [{ text: systemPrompt(todayInKolkata()) }],
        messages: [{ role: "user", content: [{ text }] }],
        inferenceConfig: { maxTokens: 400, temperature: 0 },
      })
    );
    outputText = (res.output?.message?.content ?? [])
      .map((c) => c?.text ?? "")
      .join("")
      .trim();
  } catch (err) {
    console.error("Bedrock parse-need failed", err?.name, err?.message);
    throw new HttpError(422, FALLBACK_MESSAGE, { code: "PARSER_UNAVAILABLE" });
  }

  const draft = normaliseParsed(extractJson(outputText));
  if (!draft) {
    console.warn("Bedrock returned unusable output", outputText?.slice(0, 500));
    throw new HttpError(422, FALLBACK_MESSAGE, { code: "PARSER_UNSURE" });
  }

  return ok({ draft, model: BEDROCK_MODEL_ID, original: text });
}
