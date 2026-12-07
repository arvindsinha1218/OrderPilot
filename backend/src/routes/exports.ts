// Integrations: Excel/CSV exports and Tally Prime XML (sales vouchers).
import { Router, type Request } from "express";
import { prisma } from "../lib/db";
import { orgOf } from "../lib/auth";
import { round2, type InvoiceLine } from "../lib/gst";
import { requireFeature } from "../lib/plans";
import { addDays, startOfDay } from "../lib/util";

const r = Router();

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive); defaults to the current month. */
function range(req: Request) {
  const now = new Date();
  const from = req.query.from ? startOfDay(new Date(String(req.query.from))) : new Date(now.getFullYear(), now.getMonth(), 1);
  const to = req.query.to ? addDays(startOfDay(new Date(String(req.query.to))), 1) : addDays(startOfDay(now), 1);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw new Error("Invalid date");
  return { from, to, label: `${from.toISOString().slice(0, 10)}_to_${addDays(to, -1).toISOString().slice(0, 10)}` };
}

async function issuedInvoices(orgId: string, from: Date, to: Date) {
  return prisma.invoice.findMany({
    where: { orgId, status: { in: ["issued", "partially_paid", "paid"] }, issuedAt: { gte: from, lt: to } },
    include: { customer: true },
    orderBy: { issuedAt: "asc" },
  });
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote when needed; prefix formula-like cells so spreadsheets don't execute them.
  const safe = /^[=+\-@]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const toCsv = (rows: unknown[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n"); // BOM so Excel reads ₹/UTF-8

function sendFile(res: import("express").Response, name: string, type: string, body: string) {
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(body);
}

const dmy = (d: Date | null) => (d ? d.toLocaleDateString("en-GB") : "");

/** Sales register — one row per invoice (GSTR-1 friendly columns). */
r.get("/invoices.csv", async (req, res) => {
  const { from, to, label } = range(req);
  const list = await issuedInvoices(orgOf(req), from, to);
  const rows: unknown[][] = [["Invoice No", "Date", "Customer", "GSTIN", "Place of Supply", "Taxable Value", "CGST", "SGST", "IGST", "Round Off", "Invoice Total", "Paid", "Balance", "Status", "Due Date"]];
  for (const i of list)
    rows.push([i.number, dmy(i.issuedAt), i.customer.name, i.customer.gstin ?? "", i.placeOfSupply ?? "", i.subtotal, i.cgst, i.sgst, i.igst, i.roundOff, i.total, i.amountPaid, round2(i.total - i.amountPaid), i.status, dmy(i.dueDate)]);
  sendFile(res, `sales-register_${label}.csv`, "text/csv; charset=utf-8", toCsv(rows));
});

/** HSN-wise summary (GSTR-1 table 12). */
r.get("/hsn.csv", async (req, res) => {
  const { from, to, label } = range(req);
  const list = await issuedInvoices(orgOf(req), from, to);
  const by = new Map<string, { hsn: string; desc: string; unit: string; qty: number; rate: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }>();
  for (const inv of list)
    for (const l of JSON.parse(inv.lines) as InvoiceLine[]) {
      const k = `${l.hsn ?? ""}|${l.gstRate}`;
      const e = by.get(k) ?? { hsn: l.hsn ?? "", desc: l.description, unit: l.unit, qty: 0, rate: l.gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 };
      e.qty += l.qty; e.taxable += l.taxable; e.cgst += l.cgst; e.sgst += l.sgst; e.igst += l.igst; e.total += l.total;
      by.set(k, e);
    }
  const rows: unknown[][] = [["HSN", "Description", "UQC", "Total Quantity", "GST Rate %", "Taxable Value", "CGST", "SGST", "IGST", "Total Value"]];
  for (const e of [...by.values()].sort((a, b) => a.hsn.localeCompare(b.hsn)))
    rows.push([e.hsn, e.desc, e.unit, e.qty, e.rate, round2(e.taxable), round2(e.cgst), round2(e.sgst), round2(e.igst), round2(e.total)]);
  sendFile(res, `hsn-summary_${label}.csv`, "text/csv; charset=utf-8", toCsv(rows));
});

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const amt = (n: number) => round2(n).toFixed(2);

export const TALLY_LEDGERS = { sales: "Sales", cgst: "Output CGST", sgst: "Output SGST", igst: "Output IGST", roundOff: "Round Off" };

/**
 * Tally Prime import file (Gateway of Tally → Import → Transactions). One Sales voucher per invoice.
 * Party ledgers use the customer name; create them (and the ledgers in TALLY_LEDGERS) in Tally first,
 * or let Tally create missing party ledgers on import.
 */
r.get("/tally.xml", async (req, res) => {
  await requireFeature(orgOf(req), "tallyExport");
  const { from, to, label } = range(req);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgOf(req) } });
  const list = await issuedInvoices(org.id, from, to);
  const entry = (ledger: string, amount: number, debit: boolean) =>
    `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(ledger)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit ? "Yes" : "No"}</ISDEEMEDPOSITIVE><AMOUNT>${amt(debit ? -amount : amount)}</AMOUNT></ALLLEDGERENTRIES.LIST>`;

  const vouchers = list.map((i) => {
    const d = i.issuedAt!;
    const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const credits = [
      entry(TALLY_LEDGERS.sales, i.subtotal, false),
      i.cgst ? entry(TALLY_LEDGERS.cgst, i.cgst, false) : "",
      i.sgst ? entry(TALLY_LEDGERS.sgst, i.sgst, false) : "",
      i.igst ? entry(TALLY_LEDGERS.igst, i.igst, false) : "",
      i.roundOff ? entry(TALLY_LEDGERS.roundOff, Math.abs(i.roundOff), i.roundOff < 0) : "",
    ].join("");
    return `<TALLYMESSAGE xmlns:UDF="TallyUDF"><VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Accounting Voucher View">` +
      `<DATE>${date}</DATE><VOUCHERTYPENAME>Sales</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(i.number ?? "")}</VOUCHERNUMBER>` +
      `<PARTYLEDGERNAME>${xml(i.customer.name)}</PARTYLEDGERNAME>${i.customer.gstin ? `<PARTYGSTIN>${xml(i.customer.gstin)}</PARTYGSTIN>` : ""}` +
      `${i.placeOfSupply ? `<PLACEOFSUPPLY>${xml(i.placeOfSupply)}</PLACEOFSUPPLY>` : ""}<NARRATION>${xml(`OrderPilot invoice ${i.number}`)}</NARRATION>` +
      `<PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>` +
      entry(i.customer.name, i.total, true) + credits +
      `</VOUCHER></TALLYMESSAGE>`;
  });

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA>
<REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xml(org.name)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>
<REQUESTDATA>
${vouchers.join("\n")}
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>
`;
  sendFile(res, `tally-sales_${label}.xml`, "application/xml; charset=utf-8", body);
});

export default r;
