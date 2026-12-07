// Dashboard, AI assistant and settings.
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/db";
import { orgOf, requireAdmin } from "../lib/auth";
import { STATES } from "../lib/gst";
import { aiEnabled } from "../services/ai";
import { ask, SUGGESTIONS } from "../services/assistant";
import { dailySales, lowStock, pipeline, receivables, salesSummary } from "../services/insights";
import { waConfigured } from "../services/whatsapp";

export const dashboard = Router();

dashboard.get("/", async (req, res) => {
  const orgId = orgOf(req);
  const [today, month, recv, stock, pipe, daily, recentOrders] = await Promise.all([
    salesSummary(orgId, "today"),
    salesSummary(orgId, "month"),
    receivables(orgId),
    lowStock(orgId),
    pipeline(orgId),
    dailySales(orgId, 14),
    prisma.order.findMany({ where: { orgId }, orderBy: { createdAt: "desc" }, take: 8, include: { customer: { select: { name: true } } } }),
  ]);
  res.json({ today, month, receivables: recv, lowStock: stock, pipeline: pipe, daily, recentOrders });
});

export const assistant = Router();

assistant.get("/suggestions", (_req, res) => res.json({ suggestions: SUGGESTIONS, ai: aiEnabled() }));

assistant.post("/ask", async (req, res) => {
  const b = z.object({
    question: z.string().trim().min(1).max(500),
    history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) })).max(12).default([]),
  }).parse(req.body);
  res.json(await ask(orgOf(req), b.question, b.history));
});

export const settings = Router();

settings.get("/", async (req, res) => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgOf(req) } });
  res.json({
    org,
    states: STATES,
    integrations: { whatsapp: waConfigured(), ai: aiEnabled(), verifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? "orderpilot-verify" },
  });
});

settings.put("/", requireAdmin, async (req, res) => {
  const b = z.object({
    name: z.string().trim().min(2),
    gstin: z.string().trim().toUpperCase().nullish(),
    state: z.string().trim(),
    address: z.string().trim().nullish(),
    phone: z.string().trim().nullish(),
    waPhoneNumberId: z.string().trim().nullish().transform((v) => v || null),
    invoicePrefix: z.string().trim().min(1).max(10),
    autoDraft: z.boolean(),
    autoReply: z.boolean(),
    ownerPhones: z.string().trim().default(""),
    upiId: z.string().trim().regex(/^[\w.\-]{2,}@[a-zA-Z]{2,}$/, "UPI ID looks like name@bank").nullish().or(z.literal("").transform(() => null)),
  }).partial().parse(req.body);
  res.json(await prisma.organization.update({ where: { id: orgOf(req) }, data: b }));
});
