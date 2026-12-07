// Inbox (WhatsApp messages), orders, invoices and payments.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/db";
import { HttpError, orgOf } from "../lib/auth";
import { amountInWords } from "../lib/gst";
import {
  changeStatus, createInvoiceDraft, createOrder, ingestMessage, issueInvoice, parseMessage,
  recordPayment, sendReminder, updateOrderItems, NEXT_STATUS,
} from "../services/orders";
import { sendText } from "../services/whatsapp";
import { normalizePhone } from "../lib/util";

const Item = z.object({
  productId: z.string().nullish(),
  description: z.string().optional(),
  qty: z.coerce.number().positive(),
  unit: z.string().optional(),
  rate: z.coerce.number().min(0).optional(),
  gstRate: z.coerce.number().min(0).optional(),
});

// ---------------- Inbox ----------------
export const messages = Router();

messages.get("/", async (req, res) => {
  const status = req.query.status ? String(req.query.status) : undefined;
  const list = await prisma.message.findMany({
    where: { orgId: orgOf(req), direction: "in", status: status === "open" ? { in: ["new", "parsed"] } : status },
    include: { customer: { select: { id: true, name: true, phone: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(list.map((m) => ({ ...m, parsed: m.parsed ? JSON.parse(m.parsed) : null })));
});

/** Full conversation with one phone number (both directions) — used by the demo phone simulator. */
messages.get("/thread", async (req, res) => {
  const phone = normalizePhone(String(req.query.phone ?? ""));
  res.json(await prisma.message.findMany({ where: { orgId: orgOf(req), fromPhone: phone }, orderBy: { createdAt: "asc" }, take: 200 }));
});

/** Paste or simulate a WhatsApp message (testing, or orders received by phone call / SMS). */
messages.post("/simulate", async (req, res) => {
  const b = z.object({ phone: z.string().min(8), name: z.string().optional(), body: z.string().min(1) }).parse(req.body);
  res.status(201).json(await ingestMessage(orgOf(req), b));
});

messages.post("/:id/reparse", async (req, res) => {
  const m = await prisma.message.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!m) throw new HttpError(404, "Message not found");
  const parsed = await parseMessage(m.orgId, m.body);
  await prisma.message.update({ where: { id: m.id }, data: { parsed: JSON.stringify(parsed), status: m.status === "converted" ? m.status : parsed.isOrder ? "parsed" : "new" } });
  res.json(parsed);
});

messages.post("/:id/ignore", async (req, res) => {
  const m = await prisma.message.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!m) throw new HttpError(404, "Message not found");
  res.json(await prisma.message.update({ where: { id: m.id }, data: { status: "ignored" } }));
});

/** Free-text reply to a customer from the dashboard. */
messages.post("/reply", async (req, res) => {
  const b = z.object({ customerId: z.string(), body: z.string().min(1) }).parse(req.body);
  const c = await prisma.customer.findFirst({ where: { id: b.customerId, orgId: orgOf(req) } });
  if (!c) throw new HttpError(404, "Customer not found");
  res.status(201).json(await sendText(c.orgId, c.phone, b.body, c.id));
});

// ---------------- Orders ----------------
export const orders = Router();

orders.get("/", async (req, res) => {
  const status = req.query.status ? String(req.query.status) : undefined;
  res.json(
    await prisma.order.findMany({
      where: { orgId: orgOf(req), ...(status ? { status } : {}) },
      include: { customer: { select: { id: true, name: true, phone: true } }, invoice: { select: { id: true, number: true, status: true } }, _count: { select: { items: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  );
});

orders.get("/:id", async (req, res) => {
  const o = await prisma.order.findFirst({
    where: { id: req.params.id, orgId: orgOf(req) },
    include: { customer: true, items: { include: { product: { select: { stock: true, sku: true } } } }, invoice: true },
  });
  if (!o) throw new HttpError(404, "Order not found");
  const source = o.sourceMessageId ? await prisma.message.findUnique({ where: { id: o.sourceMessageId }, select: { body: true, createdAt: true } }) : null;
  res.json({ ...o, source, nextStatuses: NEXT_STATUS[o.status] ?? [] });
});

orders.post("/", async (req, res) => {
  const b = z.object({
    customerId: z.string(),
    items: z.array(Item).min(1),
    notes: z.string().nullish(),
    channel: z.enum(["whatsapp", "phone", "counter", "website"]).optional(),
    sourceMessageId: z.string().nullish(),
  }).parse(req.body);
  res.status(201).json(await createOrder(orgOf(req), b));
});

orders.put("/:id/items", async (req, res) => {
  const b = z.object({ items: z.array(Item).min(1), notes: z.string().nullish() }).parse(req.body);
  res.json(await updateOrderItems(orgOf(req), String(req.params.id), b));
});

orders.post("/:id/status", async (req, res) => {
  const b = z.object({ status: z.string(), allowShortStock: z.boolean().optional() }).parse(req.body);
  res.json(await changeStatus(orgOf(req), String(req.params.id), b.status, b));
});

orders.post("/:id/invoice", async (req, res) => {
  res.status(201).json(await createInvoiceDraft(orgOf(req), String(req.params.id)));
});

// ---------------- Invoices ----------------
export const invoices = Router();

invoices.get("/", async (req, res) => {
  const status = req.query.status ? String(req.query.status) : undefined;
  const list = await prisma.invoice.findMany({
    where: { orgId: orgOf(req), ...(status === "unpaid" ? { status: { in: ["issued", "partially_paid"] } } : status ? { status } : {}) },
    include: { customer: { select: { id: true, name: true, phone: true } }, order: { select: { id: true, number: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  res.json(list.map(({ lines: _l, ...i }) => i));
});

invoices.get("/:id", async (req, res) => {
  const inv = await prisma.invoice.findFirst({
    where: { id: req.params.id, orgId: orgOf(req) },
    include: { customer: true, order: { select: { id: true, number: true, createdAt: true } }, payments: { orderBy: { paidAt: "asc" } }, org: true },
  });
  if (!inv) throw new HttpError(404, "Invoice not found");
  res.json({ ...inv, lines: JSON.parse(inv.lines), amountInWords: amountInWords(inv.total) });
});

invoices.post("/:id/issue", async (req, res) => {
  res.json(await issueInvoice(orgOf(req), String(req.params.id)));
});

invoices.post("/:id/payments", async (req, res) => {
  const b = z.object({
    amount: z.coerce.number().positive(),
    mode: z.enum(["cash", "upi", "bank", "cheque"]).default("upi"),
    reference: z.string().nullish(),
    paidAt: z.coerce.date().optional(),
  }).parse(req.body);
  res.status(201).json(await recordPayment(orgOf(req), String(req.params.id), b));
});

invoices.post("/:id/remind", async (req, res) => {
  res.json(await sendReminder(orgOf(req), String(req.params.id)));
});
