// Claude-powered order parsing and business Q&A. Every caller has a rule-based fallback, so the app works without AI.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { resolveLine, type CatalogItem, type ParseResult } from "./parser";

export const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;
let disabledUntil = 0;

/** Credentials the SDK can pick up: an API key / auth token, or a profile saved by `ant auth login`. */
function hasCredentials() {
  return Boolean(
    process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE ||
      fs.existsSync(path.join(os.homedir(), ".config", "anthropic")),
  );
}

/** AI is used when credentials exist, unless ORDER_PARSER=rules or a recent call failed on credentials. */
export function aiEnabled() {
  return process.env.ORDER_PARSER !== "rules" && hasCredentials() && Date.now() > disabledUntil;
}

function getClient() {
  // Resolves ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
  client ??= new Anthropic();
  return client;
}

/** On missing/invalid credentials stop trying for 10 minutes and let the rule engines answer. */
function handleAiError(err: unknown, where: string) {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError || (err instanceof Error && /credentials|api key|apiKey/i.test(err.message))) {
    disabledUntil = Date.now() + 10 * 60_000;
    console.warn(`[ai] ${where}: no usable Anthropic credentials — using rule-based fallback for 10 min`);
  } else {
    console.error(`[ai] ${where}:`, err instanceof Error ? err.message : err);
  }
}

// ---------------- Order parsing ----------------

const OrderSchema = z.object({
  is_order: z.boolean(),
  items: z.array(
    z.object({
      raw: z.string(),
      sku: z.string().nullable(),
      product_text: z.string(),
      qty: z.number(),
      unit: z.string().nullable(),
    }),
  ),
  note: z.string().nullable(),
});

// Frozen system prompt → stable cache prefix. The catalog and message go in the user turn.
const PARSE_SYSTEM = `You convert WhatsApp messages sent to an Indian wholesaler / distributor into structured order lines.
Messages are often informal, in English, Hindi, Hinglish or other Indian languages written in Latin script, with typos, abbreviations (pkt, ctn, pcs, dz) and filler ("bhai", "bhej do", "chahiye").

Rules:
- is_order is false for greetings, payment confirmations, complaints or questions that request no goods.
- One item per product requested. raw is the part of the message the item came from.
- sku: the catalog SKU the customer most likely means, or null if no catalog product fits. Never invent SKUs.
- product_text: the product as the customer wrote it.
- qty: the number of units ordered (default 1). Pack sizes inside a product name ("1kg", "500ml") are not quantities.
- unit: the unit the customer used (kg, ltr, pcs, box, carton, packet, dozen, bag, bottle...), or null.
- note: delivery instructions or anything the shopkeeper should read, else null.`;

export async function parseWithAI(body: string, catalog: CatalogItem[]): Promise<ParseResult | null> {
  if (!aiEnabled()) return null;
  try {
    const catalogText = catalog
      .slice(0, 800)
      .map((c) => `${c.sku} | ${c.name} | ${c.unit}${c.aliases ? ` | aka: ${c.aliases}` : ""}`)
      .join("\n");
    const res = await getClient().messages.parse({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(OrderSchema) },
      system: PARSE_SYSTEM,
      messages: [{ role: "user", content: `<catalog>\nSKU | Name | Unit | Aliases\n${catalogText}\n</catalog>\n\n<message>\n${body}\n</message>` }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return null;
    const out = res.parsed_output;
    const lines = out.items.map((i) => resolveLine(i.raw, i.product_text, i.qty, i.unit, catalog, i.sku));
    const matched = lines.filter((l) => l.productId).length;
    return {
      engine: "ai",
      isOrder: out.is_order && lines.length > 0,
      lines,
      unmatched: lines.length - matched,
      note: out.note ?? undefined,
    };
  } catch (err) {
    handleAiError(err, "parse");
    return null;
  }
}

// ---------------- Business assistant ----------------

const ASSISTANT_SYSTEM = `You are OrderPilot's business assistant for the owner of an Indian wholesale / distribution business.
You answer questions about sales, orders, customers, outstanding payments (receivables) and stock.

You are given a JSON snapshot of live business data. Ground every number in it; amounts are in Indian rupees — write them like ₹1,24,560.
If the snapshot does not contain what was asked, say what is missing in one line.
Keep answers short and scannable: a one-line headline, then at most 5 bullets. Point out anything that needs action (overdue payments, low stock, orders waiting for confirmation).
The answer may be read on WhatsApp: use only *bold*, plain bullets ("• ") and line breaks — no tables, no headings, no links.`;

export async function answerWithAI(question: string, snapshot: unknown, history: { role: "user" | "assistant"; content: string }[] = []): Promise<string | null> {
  if (!aiEnabled()) return null;
  try {
    const messages: Anthropic.MessageParam[] = [
      ...history.slice(-6).map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: `<business_data>\n${JSON.stringify(snapshot)}\n</business_data>\n\n${question}` },
    ];
    const res = await getClient().messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "low" },
      system: ASSISTANT_SYSTEM,
      messages,
    });
    if (res.stop_reason === "refusal") return null;
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
    return text || null;
  } catch (err) {
    handleAiError(err, "assistant");
    return null;
  }
}
