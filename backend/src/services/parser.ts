// Rule-based WhatsApp order parser. Works offline, no AI needed.
// Handles messages like:
//   "Parle G 10 box, maggi x 24, 5kg sugar"
//   "bhai 2 carton tata salt aur 10 pkt surf excel bhej do"
//   "1. Fortune oil 1L - 12\n2. Aashirvaad atta 10kg - 4 bag"

export type CatalogItem = { id: string; sku: string; name: string; aliases: string; unit: string; price: number; gstRate: number; stock: number };

export type ParsedLine = {
  raw: string;
  query: string;
  qty: number;
  unit: string;
  productId: string | null;
  productName: string | null;
  sku: string | null;
  rate: number;
  gstRate: number;
  confidence: number; // 0..1
  stock: number | null;
  available: boolean; // stock covers qty
};

export type ParseResult = {
  engine: "rules" | "ai";
  isOrder: boolean;
  lines: ParsedLine[];
  unmatched: number;
  note?: string;
};

const UNIT_ALIASES: Record<string, string> = {
  kg: "kg", kgs: "kg", kilo: "kg", kilos: "kg",
  g: "g", gm: "g", gms: "g", gram: "g", grams: "g",
  l: "ltr", lt: "ltr", ltr: "ltr", ltrs: "ltr", litre: "ltr", litres: "ltr", liter: "ltr", liters: "ltr",
  ml: "ml",
  pc: "pcs", pcs: "pcs", piece: "pcs", pieces: "pcs", nos: "pcs", no: "pcs", unit: "pcs", units: "pcs",
  box: "box", boxes: "box", bx: "box",
  carton: "carton", cartons: "carton", ctn: "carton", ctns: "carton", peti: "carton",
  case: "case", cases: "case",
  pkt: "packet", pkts: "packet", packet: "packet", packets: "packet", pack: "packet", packs: "packet",
  dozen: "dozen", dz: "dozen", doz: "dozen", darjan: "dozen",
  bag: "bag", bags: "bag", bori: "bag", sack: "bag",
  bottle: "bottle", bottles: "bottle", btl: "bottle",
  tin: "tin", tins: "tin", jar: "jar", jars: "jar", strip: "strip", strips: "strip",
};

// Filler words (English + Hinglish) that never name a product.
const STOP = new Set([
  "pls", "plz", "please", "kindly", "send", "sent", "need", "needed", "want", "required", "order", "orders", "my", "me", "us",
  "the", "a", "an", "of", "for", "to", "and", "with", "also", "more", "extra", "urgent", "today", "tomorrow", "asap",
  "bhej", "bhejo", "bhejna", "bhejdo", "do", "dena", "dedo", "de", "chahiye", "chaiye", "chahie", "hai", "he", "h",
  "bhai", "bhaiya", "sir", "ji", "madam", "hi", "hello", "hii", "namaste", "ok", "okay", "thanks", "thank", "you", "ty",
  "aur", "or", "kal", "tak", "abhi", "jaldi", "jldi", "bhi", "sath", "saath", "ka", "ki", "ke", "wala", "wale", "wali", "x", "qty", "quantity", "nag", "nos.",
]);

const GREETING_ONLY = /^(hi+|hello|hey|namaste|good (morning|evening|afternoon)|ok(ay)?|thanks?|thank you|👍|🙏)[\s!.]*$/i;

export function normalize(s: string) {
  return s.toLowerCase().replace(/[’'`]/g, "").replace(/[^a-z0-9.\s]/g, " ").replace(/\s+/g, " ").trim();
}

function bigrams(s: string) {
  const t = s.replace(/\s+/g, "");
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

/** Sørensen–Dice similarity on character bigrams (tolerates typos like "maggie" vs "maggi"). */
export function dice(a: string, b: string) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b);
  if (!A.length || !B.length) return 0;
  const counts = new Map<string, number>();
  for (const x of A) counts.set(x, (counts.get(x) ?? 0) + 1);
  let hit = 0;
  for (const x of B) {
    const c = counts.get(x);
    if (c) { hit++; counts.set(x, c - 1); }
  }
  return (2 * hit) / (A.length + B.length);
}

function names(p: CatalogItem) {
  return [p.name, p.sku, ...p.aliases.split(",")].map(normalize).filter(Boolean);
}

/** Best catalog match for a free-text product query. */
export function matchProduct(query: string, catalog: CatalogItem[]): { item: CatalogItem; score: number } | null {
  const q = normalize(query);
  if (!q) return null;
  const qTokens = q.split(" ");
  let best: { item: CatalogItem; score: number } | null = null;
  for (const item of catalog) {
    for (const n of names(item)) {
      let score = dice(q, n);
      const nTokens = n.split(" ");
      // Every query word found in the name → strong signal ("sugar" in "sugar 1kg loose").
      const covered = qTokens.filter((t) => nTokens.some((nt) => nt === t || (t.length >= 4 && dice(t, nt) >= 0.8))).length;
      if (covered === qTokens.length) score = Math.max(score, 0.75 + 0.25 * (covered / nTokens.length));
      else score = Math.max(score, 0.6 * (covered / qTokens.length));
      if (n === q) score = 1;
      if (!best || score > best.score) best = { item, score };
    }
  }
  return best && best.score >= 0.5 ? best : null;
}

const NUM = /^\d+(\.\d+)?$/;
const NUM_UNIT = /^(\d+(?:\.\d+)?)([a-z]+)$/; // "5kg", "10pkt"

/** Splits a message into candidate order lines. */
export function splitLines(body: string) {
  return body
    .split(/\n|,|;|\+|&|(?<!\d)\.\s+|\band\b|\baur\b|\balso\b/i)
    .map((s) => s.replace(/^\s*(\d+[.)]|[-*•])\s+/, "").trim()) // list bullets "1." "-" "•"
    .filter((s) => /[a-z]/i.test(s));
}

/** Extracts qty / unit / product words from one line. */
export function parseSegment(seg: string): { qty: number; unit: string | null; query: string } {
  const tokens = normalize(seg.replace(/(\d)\s*[x×*]\s*(?=\d)/gi, "$1 ").replace(/[x×*]\s*(\d)/gi, " $1")).split(" ");
  let qty: number | null = null;
  let unit: string | null = null;
  const words: string[] = [];
  const numbers: { value: number; idx: number; unit: string | null }[] = [];

  tokens.forEach((t, i) => {
    const nu = NUM_UNIT.exec(t);
    if (NUM.test(t)) numbers.push({ value: Number(t), idx: i, unit: null });
    else if (nu && UNIT_ALIASES[nu[2]]) numbers.push({ value: Number(nu[1]), idx: i, unit: UNIT_ALIASES[nu[2]] });
  });

  // Pack sizes like "1kg" or "500ml" that sit inside a product name ("aashirvaad atta 10kg") are part of the name
  // when another number is the quantity. Heuristic: the quantity is the number followed by a pack unit or, failing
  // that, the last bare number; size-like numbers stay in the query.
  const packUnits = new Set(["box", "carton", "case", "packet", "dozen", "bag", "bottle", "tin", "jar", "strip", "pcs"]);
  let chosen: (typeof numbers)[number] | undefined;
  for (const n of numbers) {
    const next = tokens[n.idx + 1];
    const u = n.unit ?? (next ? UNIT_ALIASES[next] : undefined) ?? null;
    if (u && packUnits.has(u)) { chosen = { ...n, unit: u }; break; }
  }
  if (!chosen) {
    const bare = numbers.filter((n) => !n.unit && !(tokens[n.idx + 1] && UNIT_ALIASES[tokens[n.idx + 1]]));
    chosen = bare[bare.length - 1];
  }
  if (!chosen && numbers.length) {
    const n = numbers[numbers.length - 1];
    chosen = { ...n, unit: n.unit ?? UNIT_ALIASES[tokens[n.idx + 1] ?? ""] ?? null };
  }

  tokens.forEach((t, i) => {
    if (chosen && i === chosen.idx) return;
    if (chosen && !chosen.unit && i === chosen.idx + 1 && UNIT_ALIASES[t]) { unit = UNIT_ALIASES[t]; return; }
    if (chosen && chosen.unit && i === chosen.idx + 1 && UNIT_ALIASES[t] === chosen.unit) return;
    if (STOP.has(t)) return;
    words.push(t);
  });
  if (chosen) { qty = chosen.value; unit = unit ?? chosen.unit; }
  return { qty: qty ?? 1, unit, query: words.join(" ").trim() };
}

/** Builds a ParsedLine from a query/qty/unit and the catalog (shared by the rule and AI engines). */
export function resolveLine(raw: string, query: string, qty: number, unit: string | null, catalog: CatalogItem[], sku?: string | null): ParsedLine {
  let match = sku ? catalog.find((c) => c.sku.toLowerCase() === sku.toLowerCase()) : undefined;
  let confidence = match ? 0.95 : 0;
  if (!match) {
    const m = matchProduct(query, catalog);
    if (m) { match = m.item; confidence = Math.round(m.score * 100) / 100; }
  }
  let finalQty = qty;
  let finalUnit = unit ?? match?.unit ?? "pcs";
  // Dozen of a per-piece product → pieces.
  if (match && finalUnit === "dozen" && match.unit === "pcs") { finalQty = qty * 12; finalUnit = "pcs"; }
  if (match && (unit === null || unit === match.unit)) finalUnit = match.unit;
  return {
    raw,
    query,
    qty: finalQty,
    unit: finalUnit,
    productId: match?.id ?? null,
    productName: match?.name ?? null,
    sku: match?.sku ?? null,
    rate: match?.price ?? 0,
    gstRate: match?.gstRate ?? 0,
    confidence,
    stock: match ? match.stock : null,
    available: match ? match.stock >= finalQty : false,
  };
}

export function parseWithRules(body: string, catalog: CatalogItem[]): ParseResult {
  if (GREETING_ONLY.test(body.trim())) return { engine: "rules", isOrder: false, lines: [], unmatched: 0, note: "Greeting / acknowledgement" };
  const lines = splitLines(body)
    .map((seg) => ({ seg, ...parseSegment(seg) }))
    .filter((p) => p.query.length >= 2)
    .map((p) => resolveLine(p.seg, p.query, p.qty, p.unit, catalog));
  // A message is an order if at least one line matched a product.
  const matched = lines.filter((l) => l.productId);
  return {
    engine: "rules",
    isOrder: matched.length > 0,
    lines: matched.length ? lines : [],
    unmatched: lines.length - matched.length,
    note: matched.length ? undefined : "No catalog products recognised",
  };
}
