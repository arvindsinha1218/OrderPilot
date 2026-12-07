import crypto from "node:crypto";

/** Minimal Razorpay Subscriptions client over REST (no SDK dependency). */
const BASE = "https://api.razorpay.com/v1";

export const billingGateway = () => (process.env.BILLING_GATEWAY === "razorpay" ? "razorpay" : "mock") as "razorpay" | "mock";

function creds() {
  const id = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!id || !secret) throw new Error("Razorpay is not configured (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)");
  return { id, secret };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { id, secret } = creds();
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json()) as any;
  if (!res.ok) throw new Error(`Razorpay ${res.status}: ${json?.error?.description ?? "request failed"}`);
  return json as T;
}

export type RzSubscription = {
  id: string;
  plan_id: string;
  status: string; // created | authenticated | active | pending | halted | cancelled | completed | expired
  current_end: number | null;
  short_url?: string;
  notes: Record<string, string>;
};

/** Razorpay plan ids are created once in the Razorpay dashboard and configured via env. */
export function razorpayPlanId(plan: "starter" | "growth" | "pro", interval: "monthly" | "yearly") {
  const key = `RAZORPAY_PLAN_${plan.toUpperCase()}_${interval.toUpperCase()}`;
  const id = process.env[key];
  if (!id) throw new Error(`Missing ${key} — create the plan in the Razorpay dashboard and set its id`);
  return id;
}

export const keyId = () => creds().id;

export function createSubscription(planId: string, interval: "monthly" | "yearly", notes: Record<string, string>) {
  return call<RzSubscription>("POST", "/subscriptions", {
    plan_id: planId,
    total_count: interval === "yearly" ? 10 : 120, // max billing cycles; customer can cancel anytime
    customer_notify: 1,
    notes,
  });
}

export const fetchSubscription = (id: string) => call<RzSubscription>("GET", `/subscriptions/${id}`);

export const cancelSubscription = (id: string, atCycleEnd: boolean) =>
  call<RzSubscription>("POST", `/subscriptions/${id}/cancel`, { cancel_at_cycle_end: atCycleEnd ? 1 : 0 });

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Checkout handler signature: HMAC_SHA256(payment_id + "|" + subscription_id, key_secret). */
export function verifyCheckoutSignature(paymentId: string, subscriptionId: string, signature: string) {
  const expected = crypto.createHmac("sha256", creds().secret).update(`${paymentId}|${subscriptionId}`).digest("hex");
  return safeEqual(expected, signature);
}

/** Webhook signature: HMAC_SHA256(raw body, webhook secret). */
export function verifyWebhookSignature(rawBody: Buffer, signature: string | undefined) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}
