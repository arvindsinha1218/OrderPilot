import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWithRules, type CatalogItem } from "./parser";
import { amountInWords, computeTax } from "../lib/gst";
import { detectIntent, detectPeriod } from "./assistant";

const item = (sku: string, name: string, aliases: string, unit: string, stock = 100): CatalogItem => ({ id: sku, sku, name, aliases, unit, price: 100, gstRate: 18, stock });
const CATALOG = [
  item("PG-800", "Parle-G Biscuit 800g", "parle g, parleg, glucose biscuit", "box"),
  item("MAG-70", "Maggi Noodles 70g", "maggi, maggie, noodles", "box"),
  item("TS-1", "Tata Salt 1kg", "tata salt, salt, namak", "carton", 1),
  item("SUG-50", "Sugar 50kg Bag", "sugar, cheeni, chini", "bag"),
  item("AA-10", "Aashirvaad Atta 10kg", "aashirvaad, ashirwad, atta", "bag"),
  item("FO-1", "Fortune Soyabean Oil 1L", "fortune oil, fortune, oil", "carton"),
  item("SE-1", "Surf Excel Easy Wash 1kg", "surf excel, surf", "packet"),
  item("AM-500", "Amul Butter 500g", "amul butter, butter", "pcs"),
];

const lines = (body: string) => parseWithRules(body, CATALOG).lines.map((l) => [l.sku, l.qty, l.unit]);

test("hinglish one-liner with 'aur' and filler words", () => {
  assert.deepEqual(lines("Bhai 5 box parle g, 3 box maggi aur 2 carton tata salt bhej do"), [
    ["PG-800", 5, "box"], ["MAG-70", 3, "box"], ["TS-1", 2, "carton"],
  ]);
});

test("numbered list with pack sizes inside product names", () => {
  assert.deepEqual(lines("1. Fortune oil - 4 ctn\n2. Aashirvaad atta 10kg - 10 bag\n3. surf excel 24 pkt\n4. sugar 2 bag"), [
    ["FO-1", 4, "carton"], ["AA-10", 10, "bag"], ["SE-1", 24, "packet"], ["SUG-50", 2, "bag"],
  ]);
});

test("x-notation, typos and dozen conversion", () => {
  assert.deepEqual(lines("maggie x 20\n2 dozen amul butter"), [["MAG-70", 20, "box"], ["AM-500", 24, "pcs"]]);
});

test("sentences after the order don't leak into item names", () => {
  const r = parseWithRules("need 2 dozen amul butter. New customer, Thane.", CATALOG);
  assert.deepEqual(r.lines.filter((l) => l.productId).map((l) => [l.sku, l.qty, l.confidence >= 0.9]), [["AM-500", 24, true]]);
});

test("greetings and payment messages are not orders", () => {
  assert.equal(parseWithRules("Hi", CATALOG).isOrder, false);
  assert.equal(parseWithRules("Payment done 12,400 via GPay. Thanks", CATALOG).isOrder, false);
});

test("stock availability is flagged", () => {
  const [l] = parseWithRules("5 carton tata salt", CATALOG).lines;
  assert.equal(l.available, false);
});

test("GST: intra-state splits CGST/SGST, inter-state uses IGST, total rounds to rupee", () => {
  const intra = computeTax([{ description: "A", qty: 3, unit: "box", rate: 99.99, gstRate: 18 }], false);
  assert.equal(intra.cgst, intra.sgst);
  assert.equal(intra.igst, 0);
  assert.equal(intra.total, Math.round(intra.subtotal + intra.cgst + intra.sgst));
  const inter = computeTax([{ description: "A", qty: 1, unit: "box", rate: 1000, gstRate: 12 }], true);
  assert.deepEqual([inter.igst, inter.cgst, inter.total], [120, 0, 1120]);
});

test("amount in words (Indian numbering)", () => {
  assert.equal(amountInWords(124560), "Rupees One Lakh Twenty Four Thousand Five Hundred Sixty Only");
  assert.equal(amountInWords(10000000), "Rupees One Crore Only");
});

test("assistant intent and period detection", () => {
  assert.equal(detectIntent("How much sales today?"), "sales");
  assert.equal(detectPeriod("sales this week"), "week");
  assert.equal(detectIntent("Top selling items"), "top");
  assert.equal(detectIntent("kiska udhaar baki hai"), "receivables");
  assert.equal(detectIntent("low stock items"), "stock");
});
