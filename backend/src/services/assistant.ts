// The business assistant: answers owner questions from the dashboard chat or WhatsApp.
// Uses Claude when available; otherwise a keyword-intent engine answers the common questions.
import { answerWithAI } from "./ai";
import { businessSnapshot, salesSummary, type Period, type SalesSummary } from "./insights";
import { inr } from "../lib/util";
import { takeAiQuestion } from "../lib/plans";

export type AssistantReply = {
  answer: string; // WhatsApp-style text (*bold*, • bullets)
  card: SalesSummary | null; // rich sales card for the dashboard
  suggestions: string[];
  engine: "ai" | "rules";
};

export const SUGGESTIONS = ["Sales today", "Sales this week", "Sales this month", "Top selling items", "Who owes me money?", "Low stock items", "Pending orders"];

export function detectPeriod(q: string): Period {
  const s = q.toLowerCase();
  if (/yesterday|\bkal\b/.test(s)) return "yesterday";
  if (/week|hafte|hafta|7 days/.test(s)) return "week";
  if (/month|mahine|mahina|\bmtd\b/.test(s)) return "month";
  return "today";
}

type Intent = "sales" | "top" | "receivables" | "stock" | "pending" | "help";

export function detectIntent(q: string): Intent {
  const s = q.toLowerCase();
  if (/top|best|selling|fast moving|most sold/.test(s)) return "top";
  if (/owe|outstanding|receivable|due|udhaar|udhar|baki|baaki|pending payment|collect|overdue/.test(s)) return "receivables";
  if (/stock|inventory|reorder|khatam|out of/.test(s)) return "stock";
  if (/pending|draft|confirm|unconfirmed|to dispatch|dispatch/.test(s)) return "pending";
  if (/sale|sales|revenue|turnover|business|order|bikri|kitna/.test(s)) return "sales";
  return "help";
}

const arrow = (n: number) => (n > 0 ? `↑ ${n}%` : n < 0 ? `↓ ${Math.abs(n)}%` : "→ 0%");

function salesText(s: SalesSummary) {
  const lines = [
    `*${s.label}: ${inr(s.totalSales)}* (${arrow(s.change.sales)} vs previous)`,
    `• Orders: ${s.orders} (${arrow(s.change.orders)})`,
    `• Units sold: ${s.units}`,
    `• Avg order value: ${inr(s.aov)}`,
  ];
  if (s.byChannel.length) lines.push(`• Channels: ${s.byChannel.map((c) => `${c.channel} ${inr(c.amount)} (${c.share}%)`).join(", ")}`);
  return lines.join("\n");
}

async function answerWithRules(orgId: string, question: string): Promise<string> {
  const intent = detectIntent(question);
  const period = detectPeriod(question);
  const snap = await businessSnapshot(orgId);
  switch (intent) {
    case "sales":
      return salesText(snap.sales[period]);
    case "top": {
      const s = snap.sales[period === "today" && !/today|aaj/i.test(question) ? "month" : period];
      if (!s.topItems.length) return `No sales recorded for ${s.label.toLowerCase()} yet.`;
      return [`*Top selling items — ${s.label}*`, ...s.topItems.map((t, i) => `${i + 1}. ${t.name} — ${t.qty} units, ${inr(t.amount)}`)].join("\n");
    }
    case "receivables": {
      const r = snap.receivables;
      if (!r.total) return "*No outstanding payments.* All issued invoices are paid. 🎉";
      return [
        `*Outstanding: ${inr(r.total)}* across ${r.openInvoices} invoices (overdue ${inr(r.overdue)})`,
        ...r.topDebtors.map((d) => `• ${d.name}: ${inr(d.due)}${d.overdue ? ` (overdue ${inr(d.overdue)})` : ""}`),
      ].join("\n");
    }
    case "stock": {
      const l = snap.lowStock;
      if (!l.length) return "*Stock looks healthy* — nothing is below its reorder level.";
      return [`*${l.length} item(s) at or below reorder level*`, ...l.slice(0, 10).map((p) => `• ${p.name}: ${p.stock} ${p.unit} left (reorder at ${p.reorderAt})`)].join("\n");
    }
    case "pending": {
      const o = snap.pipeline.orders;
      const f = (k: string) => o[k]?.count ?? 0;
      return [
        "*Order pipeline*",
        `• Drafts to confirm: ${f("draft")}${o.draft ? ` (${inr(o.draft.value)})` : ""}`,
        `• Confirmed, to pack: ${f("confirmed")}`,
        `• Packed, to dispatch: ${f("packed")}`,
        `• Out for delivery: ${f("dispatched")}`,
        `• WhatsApp messages awaiting review: ${snap.pipeline.messagesAwaitingReview}`,
      ].join("\n");
    }
    default:
      return ["I can answer questions like:", ...SUGGESTIONS.map((s) => `• ${s}`)].join("\n");
  }
}

export async function ask(orgId: string, question: string, history: { role: "user" | "assistant"; content: string }[] = []): Promise<AssistantReply> {
  const intent = detectIntent(question);
  const card = intent === "sales" ? await salesSummary(orgId, detectPeriod(question)) : null;
  const ai = (await takeAiQuestion(orgId)) ? await answerWithAI(question, await businessSnapshot(orgId), history) : null;
  if (ai) return { answer: ai, card, suggestions: SUGGESTIONS.slice(0, 4), engine: "ai" };
  return { answer: await answerWithRules(orgId, question), card, suggestions: SUGGESTIONS.slice(0, 4), engine: "rules" };
}
