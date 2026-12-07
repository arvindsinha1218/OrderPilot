// Order-to-cash core: message ingest → order → stock → invoice → payment.
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/db";
import { HttpError } from "../lib/auth";
import { computeTax, resolveState, round2, type TaxLine } from "../lib/gst";
import { addDays, fyLabel, inr, normalizePhone } from "../lib/util";
import { parseWithAI } from "./ai";
import { assertCanCreateOrder, hasFeature, PlanError } from "../lib/plans";
import { ask } from "./assistant";
import { parseWithRules, type CatalogItem, type ParseResult } from "./parser";
import { sendText } from "./whatsapp";

type Tx = Prisma.TransactionClient;

export type ItemInput = { productId?: string | null; description?: string; qty: number; unit?: string; rate?: number; gstRate?: number };

// ---------------- Parsing ----------------

export async function catalogFor(orgId: string): Promise<CatalogItem[]> {
  return prisma.product.findMany({
    where: { orgId, active: true },
    select: { id: true, sku: true, name: true, aliases: true, unit: true, price: true, gstRate: true, stock: true },
  });
}

export async function parseMessage(orgId: string, body: string): Promise<ParseResult> {
  const catalog = await catalogFor(orgId);
  const ai = (await hasFeature(orgId, "aiOrderReading")) ? await parseWithAI(body, catalog) : null;
  return ai ?? parseWithRules(body, catalog);
}

// ---------------- Orders ----------------

async function buildItems(tx: Tx, orgId: string, items: ItemInput[]) {
  if (!items.length) throw new HttpError(400, "Add at least one item");
  const ids = items.map((i) => i.productId).filter((x): x is string => !!x);
  const products = new Map((await tx.product.findMany({ where: { orgId, id: { in: ids } } })).map((p) => [p.id, p]));
  return items.map((i) => {
    const p = i.productId ? products.get(i.productId) : undefined;
    if (i.productId && !p) throw new HttpError(400, "Unknown product");
    if (!(i.qty > 0)) throw new HttpError(400, "Quantity must be more than 0");
    const rate = i.rate ?? p?.price ?? 0;
    const description = p?.name ?? i.description?.trim();
    if (!description) throw new HttpError(400, "Each item needs a product or a description");
    return {
      productId: p?.id ?? null,
      description,
      qty: i.qty,
      unit: i.unit ?? p?.unit ?? "pcs",
      rate,
      gstRate: i.gstRate ?? p?.gstRate ?? 0,
      amount: round2(i.qty * rate),
    };
  });
}

function totals(items: { amount: number; gstRate: number }[]) {
  const subtotal = round2(items.reduce((a, i) => a + i.amount, 0));
  const taxTotal = round2(items.reduce((a, i) => a + (i.amount * i.gstRate) / 100, 0));
  return { subtotal, taxTotal, total: round2(subtotal + taxTotal) };
}

export async function createOrder(orgId: string, input: { customerId: string; items: ItemInput[]; notes?: string | null; channel?: string; sourceMessageId?: string | null }) {
  await assertCanCreateOrder(orgId);
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id: input.customerId, orgId } });
    if (!customer) throw new HttpError(404, "Customer not found");
    const items = await buildItems(tx, orgId, input.items);
    const org = await tx.organization.update({ where: { id: orgId }, data: { nextOrderNo: { increment: 1 } } });
    const order = await tx.order.create({
      data: {
        orgId,
        number: `SO-${String(org.nextOrderNo - 1).padStart(4, "0")}`,
        customerId: customer.id,
        notes: input.notes ?? null,
        channel: input.channel ?? "whatsapp",
        sourceMessageId: input.sourceMessageId ?? null,
        ...totals(items),
        items: { create: items },
      },
      include: { items: true, customer: true },
    });
    if (input.sourceMessageId) await tx.message.updateMany({ where: { id: input.sourceMessageId, orgId }, data: { status: "converted", orderId: order.id } });
    return order;
  });
}

export async function updateOrderItems(orgId: string, orderId: string, input: { items: ItemInput[]; notes?: string | null }) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, orgId } });
    if (!order) throw new HttpError(404, "Order not found");
    if (order.status !== "draft") throw new HttpError(409, "Only draft orders can be edited");
    const items = await buildItems(tx, orgId, input.items);
    await tx.orderItem.deleteMany({ where: { orderId } });
    return tx.order.update({
      where: { id: orderId },
      data: { ...totals(items), notes: input.notes === undefined ? order.notes : input.notes, items: { create: items } },
      include: { items: true, customer: true },
    });
  });
}

export const NEXT_STATUS: Record<string, string[]> = {
  draft: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

const STATUS_MESSAGE: Record<string, (n: string) => string> = {
  confirmed: (n) => `✅ Your order *${n}* is confirmed. We'll let you know when it is dispatched.`,
  dispatched: (n) => `🚚 Your order *${n}* has been dispatched.`,
  delivered: (n) => `📦 Your order *${n}* has been delivered. Thank you for your business!`,
  cancelled: (n) => `❌ Your order *${n}* has been cancelled. Please reply here if this is unexpected.`,
};

export async function changeStatus(orgId: string, orderId: string, status: string, opts: { allowShortStock?: boolean } = {}) {
  const updated = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, orgId }, include: { items: true, invoice: true } });
    if (!order) throw new HttpError(404, "Order not found");
    if (!NEXT_STATUS[order.status]?.includes(status)) throw new HttpError(409, `Cannot move a ${order.status} order to ${status}`);

    let stockDeducted = order.stockDeducted;
    if (status === "confirmed" && !order.stockDeducted) {
      // Stock is committed on confirmation.
      const short: string[] = [];
      for (const i of order.items.filter((i) => i.productId)) {
        const p = await tx.product.findUniqueOrThrow({ where: { id: i.productId! } });
        if (p.stock < i.qty) short.push(`${p.name} (need ${i.qty}, have ${p.stock})`);
      }
      if (short.length && !opts.allowShortStock) throw new HttpError(409, `Not enough stock: ${short.join("; ")}`);
      for (const i of order.items.filter((i) => i.productId)) await tx.product.update({ where: { id: i.productId! }, data: { stock: { decrement: i.qty } } });
      stockDeducted = true;
    }
    if (status === "cancelled") {
      if (order.invoice && order.invoice.status !== "draft" && order.invoice.status !== "cancelled")
        throw new HttpError(409, "Cancel the issued invoice first (or record a credit note)");
      if (order.stockDeducted) {
        for (const i of order.items.filter((i) => i.productId)) await tx.product.update({ where: { id: i.productId! }, data: { stock: { increment: i.qty } } });
        stockDeducted = false;
      }
      if (order.invoice?.status === "draft") await tx.invoice.delete({ where: { id: order.invoice.id } });
    }
    return tx.order.update({ where: { id: orderId }, data: { status, stockDeducted }, include: { customer: true, items: true } });
  });

  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { autoReply: true } });
  const msg = STATUS_MESSAGE[status];
  if (org?.autoReply && msg && updated.channel === "whatsapp") await sendText(orgId, updated.customer.phone, msg(updated.number), updated.customerId);
  return updated;
}

// ---------------- Invoices ----------------

export async function createInvoiceDraft(orgId: string, orderId: string) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, orgId }, include: { items: { include: { product: true } }, customer: true, invoice: true } });
    if (!order) throw new HttpError(404, "Order not found");
    if (order.invoice) return order.invoice;
    if (order.status === "cancelled") throw new HttpError(409, "Order is cancelled");
    const org = await tx.organization.findUniqueOrThrow({ where: { id: orgId } });
    const sellerState = resolveState(org.gstin, org.state);
    const buyerState = resolveState(order.customer.gstin, order.customer.state) ?? sellerState;
    const interState = !!sellerState && !!buyerState && sellerState !== buyerState;
    const taxLines: TaxLine[] = order.items.map((i) => ({ description: i.description, hsn: i.product?.hsn ?? null, qty: i.qty, unit: i.unit, rate: i.rate, gstRate: i.gstRate }));
    const t = computeTax(taxLines, interState);
    return tx.invoice.create({
      data: {
        orgId, orderId, customerId: order.customerId, placeOfSupply: buyerState, interState,
        lines: JSON.stringify(t.lines), subtotal: t.subtotal, cgst: t.cgst, sgst: t.sgst, igst: t.igst, roundOff: t.roundOff, total: t.total,
      },
    });
  });
}

export async function issueInvoice(orgId: string, invoiceId: string) {
  const inv = await prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, orgId }, include: { customer: true, order: true } });
    if (!inv) throw new HttpError(404, "Invoice not found");
    if (inv.status !== "draft") throw new HttpError(409, "Invoice already issued");
    if (inv.order.status === "draft") throw new HttpError(409, "Confirm the order before issuing its invoice");
    const org = await tx.organization.update({ where: { id: orgId }, data: { nextInvoiceNo: { increment: 1 } } });
    const now = new Date();
    return tx.invoice.update({
      where: { id: invoiceId },
      data: {
        status: "issued",
        number: `${org.invoicePrefix}/${fyLabel(now)}/${String(org.nextInvoiceNo - 1).padStart(4, "0")}`,
        issuedAt: now,
        dueDate: addDays(now, inv.customer.creditDays),
      },
      include: { customer: true },
    });
  });
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { autoReply: true, name: true, upiId: true } });
  if (org?.autoReply)
    await sendText(orgId, inv.customer.phone,
      `🧾 Invoice *${inv.number}* from ${org.name}\nAmount: *${inr(inv.total)}*\nDue by: ${inv.dueDate!.toLocaleDateString("en-IN")}${org.upiId ? `\nPay by UPI to *${org.upiId}*` : ""}\nPlease reply with the UPI / bank reference once paid.`,
      inv.customerId);
  return inv;
}

export async function recordPayment(orgId: string, invoiceId: string, p: { amount: number; mode?: string; reference?: string | null; paidAt?: Date }) {
  const inv = await savePayment(orgId, invoiceId, p);
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { autoReply: true } });
  if (org?.autoReply) {
    const balance = round2(inv.total - inv.amountPaid);
    await sendText(orgId, inv.customer.phone,
      `✅ Payment of *${inr(p.amount)}* received for invoice *${inv.number}*. ${balance > 0 ? `Balance due: *${inr(balance)}*.` : "Invoice fully paid."} Thank you!`,
      inv.customerId);
  }
  return inv;
}

function savePayment(orgId: string, invoiceId: string, p: { amount: number; mode?: string; reference?: string | null; paidAt?: Date }) {
  return prisma.$transaction(async (tx) => {
    const inv = await tx.invoice.findFirst({ where: { id: invoiceId, orgId } });
    if (!inv) throw new HttpError(404, "Invoice not found");
    if (!["issued", "partially_paid"].includes(inv.status)) throw new HttpError(409, "Payments can only be recorded against issued invoices");
    const balance = round2(inv.total - inv.amountPaid);
    if (!(p.amount > 0) || p.amount > balance + 0.01) throw new HttpError(400, `Amount must be between ₹1 and the balance ${inr(balance)}`);
    await tx.payment.create({ data: { orgId, invoiceId, amount: p.amount, mode: p.mode ?? "upi", reference: p.reference ?? null, paidAt: p.paidAt ?? new Date() } });
    const amountPaid = round2(inv.amountPaid + p.amount);
    return tx.invoice.update({
      where: { id: invoiceId },
      data: { amountPaid, status: amountPaid >= inv.total - 0.01 ? "paid" : "partially_paid" },
      include: { payments: true, customer: true },
    });
  });
}

export async function sendReminder(orgId: string, invoiceId: string) {
  const inv = await prisma.invoice.findFirst({ where: { id: invoiceId, orgId }, include: { customer: true, org: true } });
  if (!inv) throw new HttpError(404, "Invoice not found");
  if (!["issued", "partially_paid"].includes(inv.status)) throw new HttpError(409, "Nothing due on this invoice");
  const due = round2(inv.total - inv.amountPaid);
  const late = inv.dueDate && inv.dueDate < new Date();
  return sendText(orgId, inv.customer.phone,
    `🙏 Payment reminder from ${inv.org.name}\nInvoice *${inv.number}* — balance *${inr(due)}*${late ? ` was due on ${inv.dueDate!.toLocaleDateString("en-IN")}` : ` due on ${inv.dueDate?.toLocaleDateString("en-IN")}`}.${inv.org.upiId ? `\nUPI: *${inv.org.upiId}*` : ""}\nPlease share the payment reference once done. Thank you!`,
    inv.customerId);
}

// ---------------- Inbound WhatsApp messages ----------------

export async function ingestMessage(orgId: string, m: { phone: string; name?: string | null; body: string; waMessageId?: string | null }) {
  const phone = normalizePhone(m.phone);
  if (m.waMessageId && (await prisma.message.findUnique({ where: { waMessageId: m.waMessageId } }))) return null; // webhook retry

  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });

  // The owner's own number talks to the business assistant.
  const owners = org.ownerPhones.split(",").map((p) => normalizePhone(p)).filter(Boolean);
  if (owners.includes(phone)) {
    await prisma.message.create({ data: { orgId, direction: "in", fromPhone: phone, fromName: m.name, body: m.body, waMessageId: m.waMessageId, status: "assistant" } });
    if (!(await hasFeature(orgId, "whatsappAssistant"))) {
      await sendText(orgId, phone, "The business assistant on WhatsApp is part of the Growth plan. Upgrade in OrderPilot → Billing to ask about sales, dues and stock here.");
      return { kind: "assistant" as const, reply: null };
    }
    const reply = await ask(orgId, m.body);
    await sendText(orgId, phone, reply.answer);
    return { kind: "assistant" as const, reply };
  }

  const customer =
    (await prisma.customer.findUnique({ where: { orgId_phone: { orgId, phone } } })) ??
    (await prisma.customer.create({ data: { orgId, phone, name: m.name?.trim() || `+${phone}` } }));

  const parsed = await parseMessage(orgId, m.body);
  const message = await prisma.message.create({
    data: {
      orgId, customerId: customer.id, direction: "in", fromPhone: phone, fromName: m.name, body: m.body,
      waMessageId: m.waMessageId, status: parsed.isOrder ? "parsed" : "new", parsed: JSON.stringify(parsed),
    },
  });

  let order = null;
  const fullyMatched = parsed.isOrder && parsed.unmatched === 0 && parsed.lines.every((l) => l.confidence >= 0.7);
  if (org.autoDraft && fullyMatched) {
    try {
      order = await createOrder(orgId, {
        customerId: customer.id,
        sourceMessageId: message.id,
        notes: parsed.note ?? null,
        items: parsed.lines.map((l) => ({ productId: l.productId, qty: l.qty, unit: l.unit })),
      });
    } catch (e) {
      if (!(e instanceof PlanError)) throw e;
      console.warn(`[orders] auto-draft skipped for ${orgId}: ${e.message}`); // message stays in the inbox
    }
  }
  if (order) {
    if (org.autoReply) {
      const short = parsed.lines.filter((l) => !l.available);
      await sendText(orgId, phone, [
        `🙏 Thanks ${customer.name.startsWith("+") ? "" : customer.name.split(" ")[0]}! We received your order *${order.number}*:`,
        ...order.items.map((i) => `• ${i.description} × ${i.qty} ${i.unit}`),
        `Estimated total: *${inr(order.total)}* (incl. GST)`,
        short.length ? `⚠️ Limited stock on: ${short.map((s) => s.productName).join(", ")} — we'll confirm availability.` : "We'll confirm it shortly.",
      ].join("\n"), customer.id);
    }
  } else if (org.autoReply && parsed.isOrder) {
    await sendText(orgId, phone, "🙏 Thanks! We've received your order and will confirm the items shortly.", customer.id);
  }
  return { kind: "order" as const, message, parsed, order };
}
