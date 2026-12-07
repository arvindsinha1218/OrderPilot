import { useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, CheckCircle2, CircleDashed, CreditCard, Download, FileSpreadsheet, Lock, MessageCircle, QrCode, Receipt, ShoppingBag, Truck } from "lucide-react";
import { api, download } from "../lib/api";
import { ErrorText, Field, PageHeader } from "../components/ui";

type S = { org: { upiId: string | null; waPhoneNumberId: string | null; ownerPhones: string }; integrations: { whatsapp: boolean; ai: boolean } };
type B = { plan: string; active: boolean; gateway: string };

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
const today = () => new Date().toISOString().slice(0, 10);

export default function Integrations() {
  const s = useQuery({ queryKey: ["settings"], queryFn: () => api<S>("/settings") });
  const b = useQuery({ queryKey: ["billing"], queryFn: () => api<B>("/billing") });
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const tallyLocked = b.data?.plan === "starter";

  async function get(kind: "invoices.csv" | "hsn.csv" | "tally.xml") {
    setBusy(kind); setErr(null);
    try { await download(`/exports/${kind}?from=${from}&to=${to}`, kind); } catch (e) { setErr(e); } finally { setBusy(null); }
  }

  return (
    <div className="max-w-5xl">
      <PageHeader title="Integrations" subtitle="Connect OrderPilot to the tools you already use." />

      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Connected</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <Card icon={<MessageCircle className="text-emerald-600" />} title="WhatsApp Business (Cloud API)" ok={!!s.data?.integrations.whatsapp && !!s.data?.org.waPhoneNumberId}
          status={s.data?.integrations.whatsapp ? (s.data.org.waPhoneNumberId ? "Connected" : "Token set; add your phone number ID") : "Mock mode: replies are logged, not sent"}>
          Receives customer orders and sends acknowledgements, dispatch updates, invoices and reminders. <Link to="/settings" className="text-emerald-700 hover:underline">Configure →</Link>
        </Card>
        <Card icon={<Bot className="text-violet-600" />} title="Claude AI" ok={!!s.data?.integrations.ai} status={s.data?.integrations.ai ? "Active" : "Not configured: rule engine in use"}>
          Reads messy orders in any language and answers business questions. Included in Growth and Pro.
        </Card>
        <Card icon={<QrCode className="text-sky-600" />} title="UPI payments" ok={!!s.data?.org.upiId} status={s.data?.org.upiId ? `Collecting to ${s.data.org.upiId}` : "Add your UPI ID"}>
          A UPI QR with the exact amount is printed on every invoice, and your UPI ID is included in WhatsApp invoices and reminders. <Link to="/settings" className="text-emerald-700 hover:underline">Set UPI ID →</Link>
        </Card>
        <Card icon={<CreditCard className="text-indigo-600" />} title="Razorpay subscriptions" ok={b.data?.gateway === "razorpay"} status={b.data?.gateway === "razorpay" ? "Live billing" : "Test mode (plans activate instantly)"}>
          Recurring billing for your OrderPilot plan with UPI AutoPay / card mandates. <Link to="/billing" className="text-emerald-700 hover:underline">Billing →</Link>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">Accounting & GST exports</h2>
      <div className="card p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="From"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <span className="pb-2 text-xs text-slate-500">Issued invoices in this date range</span>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <ExportTile icon={<FileSpreadsheet className="text-emerald-600" />} title="Sales register (Excel/CSV)" body="Invoice-wise taxable value, CGST/SGST/IGST, paid and balance. Ready for GSTR-1 B2B/B2C."
            busy={busy === "invoices.csv"} onClick={() => get("invoices.csv")} />
          <ExportTile icon={<Receipt className="text-amber-600" />} title="HSN summary (CSV)" body="HSN-wise quantity and tax totals for GSTR-1 table 12."
            busy={busy === "hsn.csv"} onClick={() => get("hsn.csv")} />
          <ExportTile icon={<Download className="text-indigo-600" />} title="Tally Prime (XML)" locked={tallyLocked}
            body={<>Sales vouchers for Gateway of Tally → Import → Transactions. Ledgers used: <i>Sales, Output CGST, Output SGST, Output IGST, Round Off</i> and the customer name.</>}
            busy={busy === "tally.xml"} onClick={() => get("tally.xml")} />
        </div>
        <div className="mt-3"><ErrorText error={err} /></div>
      </div>

      <h2 className="mb-3 mt-8 text-sm font-semibold uppercase tracking-wide text-slate-500">On the roadmap</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [<Receipt size={18} />, "e-Invoice (IRN) & e-Way Bill", "Generate IRN and e-way bills from issued invoices."],
          [<FileSpreadsheet size={18} />, "Busy & Zoho Books", "Push invoices and payments automatically."],
          [<ShoppingBag size={18} />, "Website / Shopify orders", "Bring online orders into the same pipeline."],
          [<Truck size={18} />, "Delivery partners", "Shiprocket / Porter booking from a dispatched order."],
        ].map(([icon, t, d]) => (
          <div key={String(t)} className="rounded-xl border border-dashed border-slate-300 p-4 text-sm">
            <div className="flex items-center gap-2 font-medium text-slate-700">{icon}{t}</div>
            <div className="mt-1 text-slate-500">{d}</div>
            <div className="mt-2 text-xs font-medium text-slate-400">Coming soon</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Card({ icon, title, ok, status, children }: { icon: React.ReactNode; title: string; ok: boolean; status: string; children: React.ReactNode }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">{icon}{title}</div>
        {ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <CircleDashed size={18} className="shrink-0 text-slate-400" />}
      </div>
      <div className={`mt-1 text-xs font-medium ${ok ? "text-emerald-700" : "text-slate-500"}`}>{status}</div>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  );
}

function ExportTile({ icon, title, body, busy, locked, onClick }: { icon: React.ReactNode; title: string; body: React.ReactNode; busy: boolean; locked?: boolean; onClick: () => void }) {
  return (
    <div className="flex flex-col rounded-lg border border-slate-200 p-4">
      <div className="flex items-center gap-2 font-medium text-slate-900">{icon}{title}</div>
      <p className="mt-1 flex-1 text-sm text-slate-600">{body}</p>
      <button className={`${locked ? "btn-ghost" : "btn-primary"} mt-3`} disabled={busy} onClick={onClick}>
        {locked ? <><Lock size={14} /> Growth plan</> : <><Download size={14} /> {busy ? "Preparing…" : "Download"}</>}
      </button>
    </div>
  );
}
