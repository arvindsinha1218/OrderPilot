// Subscription billing. BILLING_GATEWAY=razorpay uses Razorpay Subscriptions; anything else is a mock
// gateway that activates plans instantly (local dev and demos).
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/db";
import { HttpError, orgOf, requireAdmin, requireAuth } from "../lib/auth";
import { PLANS, TRIAL_DAYS, effectivePlan, publicPlan, usage, type PlanId } from "../lib/plans";
import { addDays } from "../lib/util";
import * as rz from "../services/razorpay";

const r = Router();

const periodEnd = (interval: string, from = new Date()) => addDays(from, interval === "yearly" ? 365 : 30);

async function activate(orgId: string, plan: PlanId, interval: string, subscriptionId: string, end: Date) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  if (org.subscriptionId && org.subscriptionId !== subscriptionId && !org.subscriptionId.startsWith("mock_") && rz.billingGateway() === "razorpay")
    await rz.cancelSubscription(org.subscriptionId, false).catch((e) => console.warn("[billing] could not cancel replaced subscription:", e.message));
  await prisma.organization.update({
    where: { id: orgId },
    data: { plan, billingInterval: interval, subscriptionId, subscriptionStatus: "active", currentPeriodEnd: end },
  });
}

// Public: pricing for the landing page.
r.get("/plans", (_req, res) => res.json({ plans: Object.values(PLANS).map(publicPlan), trialDays: TRIAL_DAYS }));

// Razorpay → us. Configure in Razorpay dashboard → Webhooks with RAZORPAY_WEBHOOK_SECRET.
r.post("/webhook", async (req, res) => {
  if (!rz.verifyWebhookSignature((req as any).rawBody, req.header("x-razorpay-signature"))) return res.status(400).json({ error: "Bad signature" });
  const event: string = req.body.event;
  const sub: rz.RzSubscription | undefined = req.body.payload?.subscription?.entity;
  const org = sub?.notes?.orgId ? await prisma.organization.findUnique({ where: { id: sub.notes.orgId } }) : null;
  if (!sub || !org) return res.json({ ok: true, ignored: true });
  const end = sub.current_end ? new Date(sub.current_end * 1000) : periodEnd(sub.notes.interval);
  const isCurrent = org.subscriptionId === sub.id;
  switch (event) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed":
      await activate(org.id, sub.notes.plan as PlanId, sub.notes.interval, sub.id, end);
      break;
    case "subscription.pending": // payment retrying — access continues
    case "subscription.halted": // retries exhausted — access stops
    case "subscription.completed":
      if (isCurrent) await prisma.organization.update({ where: { id: org.id }, data: { subscriptionStatus: event.split(".")[1] } });
      break;
    case "subscription.cancelled": // access continues until currentPeriodEnd
      if (isCurrent) await prisma.organization.update({ where: { id: org.id }, data: { subscriptionStatus: "cancelled" } });
      break;
  }
  res.json({ ok: true });
});

r.use(requireAuth);

r.get("/", async (req, res) => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgOf(req) } });
  const plan = effectivePlan(org);
  res.json({
    plan: org.plan,
    active: !!plan,
    status: org.subscriptionStatus,
    interval: org.billingInterval,
    currentPeriodEnd: org.currentPeriodEnd,
    isDemo: org.isDemo,
    gateway: rz.billingGateway(),
    usage: await usage(org.id),
    plans: Object.values(PLANS).map(publicPlan),
  });
});

r.post("/subscribe", requireAdmin, async (req, res) => {
  const b = z.object({ plan: z.enum(["starter", "growth", "pro"]), interval: z.enum(["monthly", "yearly"]).default("monthly") }).parse(req.body);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgOf(req) } });
  if (org.isDemo) throw new HttpError(403, "This is a demo workspace — sign up to choose a plan.");

  if (rz.billingGateway() === "mock") {
    await activate(org.id, b.plan, b.interval, `mock_${Date.now()}`, periodEnd(b.interval));
    return res.json({ activated: true });
  }
  const sub = await rz.createSubscription(rz.razorpayPlanId(b.plan, b.interval), b.interval, { orgId: org.id, plan: b.plan, interval: b.interval });
  // Activation arrives through the webhook once the customer completes the mandate on Razorpay's page.
  res.json({ activated: false, checkoutUrl: sub.short_url, subscriptionId: sub.id });
});

r.post("/cancel", requireAdmin, async (req, res) => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgOf(req) } });
  if (org.subscriptionStatus !== "active") throw new HttpError(409, "No active subscription to cancel");
  if (org.subscriptionId && !org.subscriptionId.startsWith("mock_") && rz.billingGateway() === "razorpay") await rz.cancelSubscription(org.subscriptionId, true);
  res.json(await prisma.organization.update({ where: { id: org.id }, data: { subscriptionStatus: "cancelled" } }));
});

export default r;
