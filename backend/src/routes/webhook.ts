// Meta WhatsApp Cloud API webhook. Configure the callback URL as https://<api-host>/api/webhook/whatsapp
import { Router } from "express";
import { prisma } from "../lib/db";
import { ingestMessage } from "../services/orders";
import { verifySignature } from "../services/whatsapp";

const r = Router();

// Subscription handshake.
r.get("/whatsapp", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === (process.env.WHATSAPP_VERIFY_TOKEN ?? "orderpilot-verify")) {
    return res.status(200).send(String(req.query["hub.challenge"] ?? ""));
  }
  res.sendStatus(403);
});

type WaValue = {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id: string; profile?: { name?: string } }[];
  messages?: { id: string; from: string; type: string; text?: { body: string } }[];
};

r.post("/whatsapp", async (req, res) => {
  if (!verifySignature((req as any).rawBody, req.header("x-hub-signature-256"))) return res.sendStatus(401);
  // Acknowledge immediately — Meta retries slow webhooks. Processing continues below.
  res.sendStatus(200);

  const entries: { changes?: { value?: WaValue }[] }[] = req.body?.entry ?? [];
  for (const entry of entries)
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (!v?.messages?.length) continue; // status callbacks (sent/delivered/read)
      const org = v.metadata?.phone_number_id ? await prisma.organization.findUnique({ where: { waPhoneNumberId: v.metadata.phone_number_id } }) : null;
      if (!org) {
        console.warn(`[wa] no organisation linked to phone_number_id ${v.metadata?.phone_number_id}`);
        continue;
      }
      for (const m of v.messages) {
        if (m.type !== "text" || !m.text?.body) continue; // MVP: text messages only
        const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
        await ingestMessage(org.id, { phone: m.from, name, body: m.text.body, waMessageId: m.id }).catch((e) => console.error("[wa] ingest failed", e));
      }
    }
});

export default r;
