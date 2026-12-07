// Business metrics used by the dashboard and the AI assistant.
import { prisma } from "../lib/db";
import { round2 } from "../lib/gst";
import { addDays, startOfDay } from "../lib/util";

export type Period = "today" | "yesterday" | "week" | "month";

const SALE_STATUSES = ["confirmed", "packed", "dispatched", "delivered"];

export function periodRange(p: Period, now = new Date()): { from: Date; to: Date; prevFrom: Date; prevTo: Date; label: string } {
  const today = startOfDay(now);
  switch (p) {
    case "today":
      return { from: today, to: now, prevFrom: addDays(today, -1), prevTo: addDays(now, -1), label: "Today" };
    case "yesterday":
      return { from: addDays(today, -1), to: today, prevFrom: addDays(today, -2), prevTo: addDays(today, -1), label: "Yesterday" };
    case "week": {
      const from = addDays(today, -6);
      return { from, to: now, prevFrom: addDays(from, -7), prevTo: addDays(now, -7), label: "Last 7 days" };
    }
    case "month": {
      const from = new Date(now.getFullYear(), now.getMonth(), 1);
      const prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const elapsed = now.getTime() - from.getTime();
      return { from, to: now, prevFrom, prevTo: new Date(prevFrom.getTime() + elapsed), label: "This month" };
    }
  }
}

async function salesIn(orgId: string, from: Date, to: Date) {
  const orders = await prisma.order.findMany({
    where: { orgId, status: { in: SALE_STATUSES }, createdAt: { gte: from, lt: to } },
    select: { total: true, channel: true, items: { select: { qty: true, description: true, productId: true, amount: true } } },
  });
  const total = round2(orders.reduce((a, o) => a + o.total, 0));
  const units = orders.reduce((a, o) => a + o.items.reduce((b, i) => b + i.qty, 0), 0);
  return { orders, total, count: orders.length, units, aov: orders.length ? round2(total / orders.length) : 0 };
}

const pct = (cur: number, prev: number) => (prev ? round2(((cur - prev) / prev) * 100) : cur ? 100 : 0);

export type SalesSummary = {
  period: Period;
  label: string;
  asOf: string;
  totalSales: number;
  orders: number;
  units: number;
  aov: number;
  change: { sales: number; orders: number; units: number; aov: number };
  byChannel: { channel: string; amount: number; share: number }[];
  topItems: { name: string; qty: number; amount: number }[];
};

export async function salesSummary(orgId: string, period: Period): Promise<SalesSummary> {
  const r = periodRange(period);
  const [cur, prev] = await Promise.all([salesIn(orgId, r.from, r.to), salesIn(orgId, r.prevFrom, r.prevTo)]);

  const channels = new Map<string, number>();
  for (const o of cur.orders) channels.set(o.channel, (channels.get(o.channel) ?? 0) + o.total);
  const byChannel = [...channels.entries()]
    .map(([channel, amount]) => ({ channel, amount: round2(amount), share: cur.total ? round2((amount / cur.total) * 100) : 0 }))
    .sort((a, b) => b.amount - a.amount);

  const items = new Map<string, { name: string; qty: number; amount: number }>();
  for (const o of cur.orders)
    for (const i of o.items) {
      const k = i.productId ?? i.description;
      const e = items.get(k) ?? { name: i.description, qty: 0, amount: 0 };
      e.qty += i.qty; e.amount = round2(e.amount + i.amount);
      items.set(k, e);
    }
  const topItems = [...items.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);

  return {
    period,
    label: r.label,
    asOf: new Date().toISOString(),
    totalSales: cur.total,
    orders: cur.count,
    units: cur.units,
    aov: cur.aov,
    change: { sales: pct(cur.total, prev.total), orders: pct(cur.count, prev.count), units: pct(cur.units, prev.units), aov: pct(cur.aov, prev.aov) },
    byChannel,
    topItems,
  };
}

export async function receivables(orgId: string) {
  const open = await prisma.invoice.findMany({
    where: { orgId, status: { in: ["issued", "partially_paid"] } },
    include: { customer: { select: { name: true, phone: true } } },
  });
  const now = Date.now();
  const buckets = { current: 0, d1_15: 0, d16_30: 0, d31_60: 0, d60plus: 0 };
  const byCustomer = new Map<string, { name: string; due: number; overdue: number }>();
  let total = 0, overdue = 0;
  for (const inv of open) {
    const due = round2(inv.total - inv.amountPaid);
    total += due;
    const late = inv.dueDate ? Math.floor((now - inv.dueDate.getTime()) / 86_400_000) : 0;
    if (late <= 0) buckets.current += due;
    else {
      overdue += due;
      if (late <= 15) buckets.d1_15 += due;
      else if (late <= 30) buckets.d16_30 += due;
      else if (late <= 60) buckets.d31_60 += due;
      else buckets.d60plus += due;
    }
    const c = byCustomer.get(inv.customerId) ?? { name: inv.customer.name, due: 0, overdue: 0 };
    c.due = round2(c.due + due);
    if (late > 0) c.overdue = round2(c.overdue + due);
    byCustomer.set(inv.customerId, c);
  }
  for (const k of Object.keys(buckets) as (keyof typeof buckets)[]) buckets[k] = round2(buckets[k]);
  return {
    total: round2(total),
    overdue: round2(overdue),
    openInvoices: open.length,
    buckets,
    topDebtors: [...byCustomer.values()].sort((a, b) => b.due - a.due).slice(0, 5),
  };
}

export async function lowStock(orgId: string) {
  const products = await prisma.product.findMany({ where: { orgId, active: true }, orderBy: { stock: "asc" } });
  return products.filter((p) => p.stock <= p.lowStockAt).map((p) => ({ sku: p.sku, name: p.name, stock: p.stock, unit: p.unit, reorderAt: p.lowStockAt }));
}

export async function pipeline(orgId: string) {
  const [byStatus, newMessages] = await Promise.all([
    prisma.order.groupBy({ by: ["status"], where: { orgId }, _count: true, _sum: { total: true } }),
    prisma.message.count({ where: { orgId, direction: "in", status: { in: ["new", "parsed"] } } }),
  ]);
  return {
    orders: Object.fromEntries(byStatus.map((s) => [s.status, { count: s._count, value: round2(s._sum.total ?? 0) }])),
    messagesAwaitingReview: newMessages,
  };
}

/** Daily confirmed sales for the last `days` days (dashboard chart). */
export async function dailySales(orgId: string, days = 14) {
  const from = addDays(startOfDay(), -(days - 1));
  const orders = await prisma.order.findMany({
    where: { orgId, status: { in: SALE_STATUSES }, createdAt: { gte: from } },
    select: { total: true, createdAt: true },
  });
  const out: { date: string; sales: number; orders: number }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const key = d.toISOString().slice(0, 10);
    const day = orders.filter((o) => startOfDay(o.createdAt).getTime() === d.getTime());
    out.push({ date: key, sales: round2(day.reduce((a, o) => a + o.total, 0)), orders: day.length });
  }
  return out;
}

/** Everything the assistant may need, in one JSON snapshot. */
export async function businessSnapshot(orgId: string) {
  const [org, today, yesterday, week, month, recv, stock, pipe] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { name: true, state: true } }),
    salesSummary(orgId, "today"),
    salesSummary(orgId, "yesterday"),
    salesSummary(orgId, "week"),
    salesSummary(orgId, "month"),
    receivables(orgId),
    lowStock(orgId),
    pipeline(orgId),
  ]);
  return { business: org, generatedAt: new Date().toISOString(), sales: { today, yesterday, week, month }, receivables: recv, lowStock: stock, pipeline: pipe };
}
