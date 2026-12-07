import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, IndianRupee, Printer, Send } from "lucide-react";
import { api, fmtDate, inr, post } from "../lib/api";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader } from "../components/ui";

type Inv = {
  id: string; number: string | null; status: string; total: number; amountPaid: number; issuedAt: string | null; dueDate: string | null; createdAt: string;
  customer: { id: string; name: string; phone: string }; order: { id: string; number: string };
};
type InvDetail = Inv & {
  subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; interState: boolean; placeOfSupply: string | null;
  lines: { description: string; hsn: string | null; qty: number; unit: string; rate: number; gstRate: number; taxable: number; total: number }[];
  payments: { id: string; amount: number; mode: string; reference: string | null; paidAt: string }[];
};

const FILTERS: [string, string][] = [["unpaid", "Unpaid"], ["draft", "Drafts"], ["paid", "Paid"], ["", "All"]];
const isOverdue = (i: Inv) => ["issued", "partially_paid"].includes(i.status) && !!i.dueDate && new Date(i.dueDate) < new Date();

export default function Invoices() {
  const [sp, setSp] = useSearchParams();
  const [filter, setFilter] = useState("unpaid");
  const openId = sp.get("open");
  const list = useQuery({ queryKey: ["invoices", filter], queryFn: () => api<Inv[]>(`/invoices${filter ? `?status=${filter}` : ""}`) });
  const due = (list.data ?? []).reduce((a, i) => a + (["issued", "partially_paid"].includes(i.status) ? i.total - i.amountPaid : 0), 0);

  return (
    <div>
      <PageHeader title="Invoices & Payments" subtitle={filter === "unpaid" ? `${inr(due)} outstanding` : undefined} />
      <div className="mb-4 flex gap-1">
        {FILTERS.map(([v, l]) => <button key={v} onClick={() => setFilter(v)} className={`btn ${filter === v ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{l}</button>)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">Invoice</th><th className="th">Customer</th><th className="th">Order</th><th className="th">Due</th><th className="th text-right">Total</th><th className="th text-right">Balance</th><th className="th">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.data?.map((i) => (
              <tr key={i.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSp({ open: i.id })}>
                <td className="td"><div className="font-medium text-slate-900">{i.number ?? "Draft"}</div><div className="text-xs text-slate-500">{fmtDate(i.issuedAt ?? i.createdAt)}</div></td>
                <td className="td">{i.customer.name}</td>
                <td className="td">{i.order.number}</td>
                <td className={`td ${isOverdue(i) ? "font-medium text-red-600" : ""}`}>{fmtDate(i.dueDate)}</td>
                <td className="td text-right tabular-nums">{inr(i.total)}</td>
                <td className="td text-right tabular-nums">{inr(i.total - i.amountPaid)}</td>
                <td className="td"><Badge value={isOverdue(i) ? "overdue" : i.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data?.length === 0 && <Empty>No invoices.</Empty>}
      </div>
      {openId && <InvoiceDetail id={openId} onClose={() => setSp({})} />}
    </div>
  );
}

function InvoiceDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["invoice", id], queryFn: () => api<InvDetail>(`/invoices/${id}`) });
  const inv = q.data;
  const [pay, setPay] = useState({ amount: "", mode: "upi", reference: "" });
  const invalidate = () => { ["invoice", "invoices", "dashboard", "customers"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); };
  const issue = useMutation({ mutationFn: () => post(`/invoices/${id}/issue`), onSuccess: invalidate });
  const record = useMutation({ mutationFn: () => post(`/invoices/${id}/payments`, { ...pay, amount: Number(pay.amount) }), onSuccess: () => { setPay({ amount: "", mode: "upi", reference: "" }); invalidate(); } });
  const remind = useMutation({ mutationFn: () => post(`/invoices/${id}/remind`) });
  const balance = inv ? Math.round((inv.total - inv.amountPaid) * 100) / 100 : 0;

  return (
    <Modal open onClose={onClose} wide title={inv ? <span className="flex items-center gap-2">{inv.number ?? "Draft invoice"} <Badge value={inv.status} /></span> : "Invoice"}>
      {!inv ? <div className="text-sm text-slate-500">Loading…</div> : (
        <div className="space-y-4">
          <div className="grid gap-3 text-sm sm:grid-cols-4">
            <div><div className="text-xs text-slate-500">Customer</div><div className="font-medium">{inv.customer.name}</div></div>
            <div><div className="text-xs text-slate-500">Order</div><Link className="text-emerald-700 hover:underline" to={`/orders/${inv.order.id}`}>{inv.order.number}</Link></div>
            <div><div className="text-xs text-slate-500">Place of supply</div><div>{inv.placeOfSupply ?? "—"} ({inv.interState ? "IGST" : "CGST + SGST"})</div></div>
            <div><div className="text-xs text-slate-500">Due date</div><div>{fmtDate(inv.dueDate)}</div></div>
          </div>
          <table className="w-full rounded-lg border border-slate-200">
            <thead className="bg-slate-50"><tr><th className="th">Item</th><th className="th">HSN</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">Taxable</th><th className="th text-right">GST</th><th className="th text-right">Total</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {inv.lines.map((l, i) => <tr key={i}><td className="td">{l.description}</td><td className="td">{l.hsn ?? "—"}</td><td className="td text-right">{l.qty} {l.unit}</td><td className="td text-right">{inr(l.rate, true)}</td><td className="td text-right">{inr(l.taxable, true)}</td><td className="td text-right">{l.gstRate}%</td><td className="td text-right">{inr(l.total, true)}</td></tr>)}
            </tbody>
          </table>
          <div className="ml-auto w-64 space-y-1 text-sm">
            <Row l="Taxable value" v={inv.subtotal} />
            {inv.interState ? <Row l="IGST" v={inv.igst} /> : <><Row l="CGST" v={inv.cgst} /><Row l="SGST" v={inv.sgst} /></>}
            {inv.roundOff !== 0 && <Row l="Round off" v={inv.roundOff} />}
            <div className="flex justify-between border-t border-slate-200 pt-1 font-semibold"><span>Total</span><span>{inr(inv.total, true)}</span></div>
            {inv.amountPaid > 0 && <><Row l="Paid" v={-inv.amountPaid} /><div className="flex justify-between font-semibold text-red-600"><span>Balance</span><span>{inr(balance, true)}</span></div></>}
          </div>

          {inv.payments.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase text-slate-500">Payments</div>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {inv.payments.map((p) => <li key={p.id} className="flex justify-between px-3 py-1.5"><span>{fmtDate(p.paidAt)} · <span className="uppercase">{p.mode}</span>{p.reference ? ` · ${p.reference}` : ""}</span><span className="tabular-nums">{inr(p.amount, true)}</span></li>)}
              </ul>
            </div>
          )}

          {["issued", "partially_paid"].includes(inv.status) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 text-sm font-semibold text-slate-800">Record payment</div>
              <div className="grid gap-2 sm:grid-cols-[1fr_120px_1fr_auto]">
                <Field label="Amount"><input className="input" type="number" placeholder={String(balance)} value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
                <Field label="Mode"><select className="input" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>{["upi", "bank", "cash", "cheque"].map((m) => <option key={m}>{m}</option>)}</select></Field>
                <Field label="Reference / UTR"><input className="input" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
                <div className="flex items-end gap-1">
                  <button className="btn-ghost" onClick={() => setPay({ ...pay, amount: String(balance) })}>Full</button>
                  <button className="btn-primary" disabled={!Number(pay.amount) || record.isPending} onClick={() => record.mutate()}><IndianRupee size={14} /> Save</button>
                </div>
              </div>
            </div>
          )}

          <ErrorText error={issue.error ?? record.error ?? remind.error} />
          {remind.isSuccess && <p className="text-sm text-emerald-700">Reminder sent on WhatsApp.</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
            <Link className="btn-ghost" to={`/invoices/${inv.id}/print`} target="_blank"><Printer size={14} /> Print / PDF</Link>
            {["issued", "partially_paid"].includes(inv.status) && <button className="btn-ghost" onClick={() => remind.mutate()} disabled={remind.isPending}><BellRing size={14} /> Send payment reminder</button>}
            {inv.status === "draft" && <button className="btn-primary" onClick={() => issue.mutate()} disabled={issue.isPending}><Send size={14} /> Issue & send on WhatsApp</button>}
          </div>
        </div>
      )}
    </Modal>
  );
}

const Row = ({ l, v }: { l: string; v: number }) => <div className="flex justify-between text-slate-600"><span>{l}</span><span className="tabular-nums">{inr(v, true)}</span></div>;
