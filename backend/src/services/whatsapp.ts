// WhatsApp Cloud API (Meta) — outbound text messages and webhook signature checks.
// Without WHATSAPP_TOKEN the app runs in mock mode: replies are stored and logged, not sent.
import crypto from "node:crypto";
import { prisma } from "../lib/db";

export const waConfigured = () => Boolean(process.env.WHATSAPP_TOKEN);

export function verifySignature(rawBody: Buffer | undefined, header: string | undefined) {
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (!secret) return true; // not configured (dev) — README tells you to set it in production
  if (!rawBody || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const got = header.slice(7);
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

/** Sends a WhatsApp text and records it in the conversation. Never throws — a failed send is stored as "failed". */
export async function sendText(orgId: string, to: string, body: string, customerId?: string | null) {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { waPhoneNumberId: true } });
  let status = "sent";
  let waMessageId: string | undefined;
  if (waConfigured() && org?.waPhoneNumberId) {
    try {
      const v = process.env.WHATSAPP_API_VERSION ?? "v21.0";
      const res = await fetch(`https://graph.facebook.com/${v}/${org.waPhoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { preview_url: false, body } }),
      });
      const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message: string } };
      if (!res.ok) throw new Error(data.error?.message ?? res.statusText);
      waMessageId = data.messages?.[0]?.id;
    } catch (e) {
      status = "failed";
      console.error("[wa] send failed:", e instanceof Error ? e.message : e);
    }
  } else {
    console.log(`[wa:mock] → ${to}\n${body}\n`);
  }
  return prisma.message.create({
    data: { orgId, customerId: customerId ?? null, direction: "out", fromPhone: to, body, status, waMessageId },
  });
}
