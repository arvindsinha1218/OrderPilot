// Subscription plans, entitlements and usage limits.
import type { Organization } from "@prisma/client";
import { prisma } from "./db";
import { startOfDay } from "./util";

export type PlanId = "starter" | "growth" | "pro";
export type Feature = "aiOrderReading" | "aiAssistant" | "whatsappAssistant" | "tallyExport";

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  priceMonthly: number; // INR, display only — the charged amount comes from the Razorpay plan
  priceYearly: number;
  ordersPerMonth: number;
  aiQuestionsPerMonth: number;
  features: Feature[];
  highlights: string[];
};

const UNLIMITED = Number.POSITIVE_INFINITY;

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: "starter",
    name: "Starter",
    tagline: "Stop retyping WhatsApp orders",
    priceMonthly: 2499,
    priceYearly: 24990,
    ordersPerMonth: 300,
    aiQuestionsPerMonth: 0,
    features: [],
    highlights: [
      "WhatsApp inbox + auto-replies",
      "Order reading (rule engine, English + Hinglish)",
      "Up to 300 orders / month",
      "Stock tracking",
      "GST invoices with UPI QR",
      "Payments, ageing and WhatsApp reminders",
      "Excel / CSV exports",
    ],
  },
  growth: {
    id: "growth",
    name: "Growth",
    tagline: "AI that reads every order",
    priceMonthly: 4999,
    priceYearly: 49990,
    ordersPerMonth: 1500,
    aiQuestionsPerMonth: 300,
    features: ["aiOrderReading", "aiAssistant", "whatsappAssistant", "tallyExport"],
    highlights: [
      "Everything in Starter",
      "Claude AI order reading (typos, any language)",
      "AI business assistant: 300 questions / month",
      "Owner assistant on WhatsApp",
      "Tally Prime export",
      "Up to 1,500 orders / month",
    ],
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "For high-volume distributors",
    priceMonthly: 9999,
    priceYearly: 99990,
    ordersPerMonth: UNLIMITED,
    aiQuestionsPerMonth: 2000,
    features: ["aiOrderReading", "aiAssistant", "whatsappAssistant", "tallyExport"],
    highlights: [
      "Everything in Growth",
      "Unlimited orders",
      "AI assistant: 2,000 questions / month",
      "Priority onboarding: catalog and alias setup",
      "Priority support",
    ],
  },
};

export const TRIAL_DAYS = 14;

const FEATURE_LABEL: Record<Feature, string> = {
  aiOrderReading: "AI order reading",
  aiAssistant: "The AI business assistant",
  whatsappAssistant: "The owner assistant on WhatsApp",
  tallyExport: "Tally export",
};

/** Rendered as HTTP 402 by the error handler; the web app opens the upgrade dialog. */
export class PlanError extends Error {
  constructor(message: string, public detail: { feature?: Feature; limit?: "orders"; plan: PlanId | null }) {
    super(message);
  }
}

/**
 * The plan an org is entitled to right now, or null when the trial has ended / payment failed.
 * Paid access continues through Razorpay's retry window ("pending") and until the end of a cancelled period.
 */
export function effectivePlan(org: Pick<Organization, "plan" | "subscriptionStatus" | "currentPeriodEnd">): Plan | null {
  const plan = PLANS[org.plan as PlanId] ?? PLANS.starter;
  const inPeriod = !!org.currentPeriodEnd && org.currentPeriodEnd.getTime() > Date.now();
  if (org.subscriptionStatus === "active" || org.subscriptionStatus === "pending") return plan;
  if ((org.subscriptionStatus === "trialing" || org.subscriptionStatus === "cancelled") && inPeriod) return plan;
  return null;
}

export async function planFor(orgId: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  return { org, plan: effectivePlan(org) };
}

export async function hasFeature(orgId: string, feature: Feature) {
  return !!(await planFor(orgId)).plan?.features.includes(feature);
}

export async function requireFeature(orgId: string, feature: Feature) {
  const { plan } = await planFor(orgId);
  if (!plan) throw new PlanError("Your trial or subscription has ended. Choose a plan to continue.", { plan: null });
  if (!plan.features.includes(feature)) {
    const needed = (Object.values(PLANS).find((p) => p.features.includes(feature)) ?? PLANS.growth).name;
    throw new PlanError(`${FEATURE_LABEL[feature]} is available on the ${needed} plan and above.`, { feature, plan: plan.id });
  }
}

const monthStart = () => { const d = startOfDay(); d.setDate(1); return d; };

export const ordersThisMonth = (orgId: string) => prisma.order.count({ where: { orgId, createdAt: { gte: monthStart() } } });

/** Called before creating an order (dashboard or auto-draft). */
export async function assertCanCreateOrder(orgId: string) {
  const { plan } = await planFor(orgId);
  if (!plan) throw new PlanError("Your trial or subscription has ended. Choose a plan to keep creating orders.", { plan: null });
  if (Number.isFinite(plan.ordersPerMonth) && (await ordersThisMonth(orgId)) >= plan.ordersPerMonth)
    throw new PlanError(`You've reached the ${plan.ordersPerMonth} orders/month limit of the ${plan.name} plan.`, { limit: "orders", plan: plan.id });
}

const period = () => new Date().toISOString().slice(0, 7);

/** Reserves one AI assistant question. Returns false when the plan has no AI or the monthly quota is used up. */
export async function takeAiQuestion(orgId: string) {
  const { org, plan } = await planFor(orgId);
  if (!plan?.features.includes("aiAssistant")) return false;
  const used = org.aiUsagePeriod === period() ? org.aiQuestionsUsed : 0;
  if (used >= plan.aiQuestionsPerMonth) return false;
  await prisma.organization.update({ where: { id: orgId }, data: { aiUsagePeriod: period(), aiQuestionsUsed: used + 1 } });
  return true;
}

export async function usage(orgId: string) {
  const { org, plan } = await planFor(orgId);
  return {
    orders: { used: await ordersThisMonth(orgId), limit: plan && Number.isFinite(plan.ordersPerMonth) ? plan.ordersPerMonth : null },
    aiQuestions: { used: org.aiUsagePeriod === period() ? org.aiQuestionsUsed : 0, limit: plan?.aiQuestionsPerMonth ?? 0 },
  };
}

export const publicPlan = (p: Plan) => ({ ...p, ordersPerMonth: Number.isFinite(p.ordersPerMonth) ? p.ordersPerMonth : null });
