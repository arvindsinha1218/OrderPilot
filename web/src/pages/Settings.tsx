import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { api, put } from "../lib/api";
import { ErrorText, Field, PageHeader } from "../components/ui";

type S = {
  org: { name: string; gstin: string | null; state: string; address: string | null; phone: string | null; waPhoneNumberId: string | null; invoicePrefix: string; autoDraft: boolean; autoReply: boolean; ownerPhones: string; upiId: string | null };
  states: string[];
  integrations: { whatsapp: boolean; ai: boolean; verifyToken: string };
};

export default function Settings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<S>("/settings") });
  const [f, setF] = useState<S["org"] | null>(null);
  useEffect(() => { if (q.data) setF(q.data.org); }, [q.data]);
  const m = useMutation({ mutationFn: () => put("/settings", f), onSuccess: () => { qc.invalidateQueries({ queryKey: ["settings"] }); qc.invalidateQueries({ queryKey: ["me"] }); } });
  if (!f || !q.data) return <div className="text-sm text-slate-500">Loading…</div>;
  const set = (k: keyof S["org"]) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const webhook = `${location.protocol}//<your-api-host>/api/webhook/whatsapp`;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Settings" />
      <section className="card space-y-3 p-5">
        <h2 className="font-semibold text-slate-900">Business profile (printed on invoices)</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Business name"><input className="input" value={f.name} onChange={set("name")} /></Field>
          <Field label="GSTIN"><input className="input uppercase" value={f.gstin ?? ""} onChange={set("gstin")} /></Field>
          <Field label="State" hint="Decides CGST+SGST (same state) or IGST (other state)">
            <select className="input" value={f.state} onChange={set("state")}>{q.data.states.map((s) => <option key={s}>{s}</option>)}</select>
          </Field>
          <Field label="Invoice prefix" hint={`Numbers look like ${f.invoicePrefix}/26-27/0001`}><input className="input" value={f.invoicePrefix} onChange={set("invoicePrefix")} /></Field>
          <div className="sm:col-span-2"><Field label="Address"><input className="input" value={f.address ?? ""} onChange={set("address")} /></Field></div>
          <Field label="Phone"><input className="input" value={f.phone ?? ""} onChange={set("phone")} /></Field>
          <Field label="UPI ID for collections" hint="Printed as a QR on invoices and sent with WhatsApp invoices and reminders"><input className="input" value={f.upiId ?? ""} onChange={set("upiId")} placeholder="yourbusiness@okhdfcbank" /></Field>
        </div>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold text-slate-900">WhatsApp</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          <Status ok={q.data.integrations.whatsapp} label={q.data.integrations.whatsapp ? "Cloud API token set" : "Mock mode: replies are logged, not sent"} />
          <Status ok={q.data.integrations.ai} label={q.data.integrations.ai ? "Claude AI order reading on" : "Rule-based order reading"} />
        </div>
        <Field label="WhatsApp phone number ID" hint="From Meta → WhatsApp → API setup. Messages to this number land in this account's inbox.">
          <input className="input" value={f.waPhoneNumberId ?? ""} onChange={set("waPhoneNumberId")} />
        </Field>
        <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          Webhook callback URL: <code className="text-slate-800">{webhook}</code><br />
          Verify token: <code className="text-slate-800">{q.data.integrations.verifyToken}</code> · Subscribe to the <code>messages</code> field.
        </div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={f.autoDraft} onChange={(e) => setF({ ...f, autoDraft: e.target.checked })} /> <span>Create draft orders automatically when every line of a message matches the catalog <span className="text-slate-500">(you still confirm them)</span></span></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5" checked={f.autoReply} onChange={(e) => setF({ ...f, autoReply: e.target.checked })} /> <span>Send automatic WhatsApp replies: order received, confirmed, dispatched, invoice issued</span></label>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold text-slate-900">AI Assistant on WhatsApp</h2>
        <Field label="Owner / manager WhatsApp numbers" hint="Comma-separated. Messages from these numbers are answered by the business assistant (sales, dues, stock) instead of being treated as orders.">
          <input className="input" value={f.ownerPhones} onChange={set("ownerPhones")} placeholder="98200 11223, 98200 44556" />
        </Field>
      </section>

      <ErrorText error={m.error} />
      <div className="flex items-center justify-end gap-3">
        {m.isSuccess && <span className="text-sm text-emerald-700">Saved</span>}
        <button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Save settings</button>
      </div>
    </div>
  );
}

function Status({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${ok ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{ok ? <CheckCircle2 size={13} /> : <CircleDashed size={13} />}{label}</span>;
}
