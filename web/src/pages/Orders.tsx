import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus } from "lucide-react";
import { api, fmtTime, inr, phoneFmt, post, put, type Customer, type Order } from "../lib/api";
import ItemsEditor, { type EditItem } from "../components/ItemsEditor";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader } from "../components/ui";

const STATUSES = ["", "draft", "confirmed", "packed", "dispatched", "delivered", "cancelled"];
const ACTION_LABEL: Record<string, string> = { confirmed: "Confirm & reserve stock", packed: "Mark packed", dispatched: "Mark dispatched", delivered: "Mark delivered", cancelled: "Cancel order" };

export default function Orders() {
  const { id } = useParams();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const status = sp.get("status") ?? "";
  const [newOpen, setNewOpen] = useState(false);
  const list = useQuery({ queryKey: ["orders", status], queryFn: () => api<Order[]>(`/orders${status ? `?status=${status}` : ""}`) });

  return (
    <div>
      <PageHeader title="Orders" subtitle="Draft → confirmed (stock reserved) → packed → dispatched → delivered" actions={<button className="btn-primary" onClick={() => setNewOpen(true)}><Plus size={15} /> New order</button>} />
      <div className="mb-4 flex flex-wrap gap-1">
        {STATUSES.map((s) => <button key={s} onClick={() => setSp(s ? { status: s } : {})} className={`btn capitalize ${status === s ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{s || "All"}</button>)}
      </div>
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">Order</th><th className="th">Customer</th><th className="th">Channel</th><th className="th">Items</th><th className="th text-right">Total</th><th className="th">Status</th><th className="th">Invoice</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.data?.map((o) => (
              <tr key={o.id} className="cursor-pointer hover:bg-slate-50" onClick={() => nav(`/orders/${o.id}${status ? `?status=${status}` : ""}`)}>
                <td className="td"><div className="font-medium text-slate-900">{o.number}</div><div className="text-xs text-slate-500">{fmtTime(o.createdAt)}</div></td>
                <td className="td">{o.customer.name}</td>
                <td className="td capitalize">{o.channel}</td>
                <td className="td">{o._count?.items}</td>
                <td className="td text-right tabular-nums">{inr(o.total)}</td>
                <td className="td"><Badge value={o.status} /></td>
                <td className="td">{o.invoice ? <Badge value={o.invoice.status} /> : <span className="text-xs text-slate-400">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data?.length === 0 && <Empty>No orders.</Empty>}
      </div>
      {id && <OrderDetail id={id} onClose={() => nav(`/orders${status ? `?status=${status}` : ""}`)} />}
      <NewOrder open={newOpen} onClose={() => setNewOpen(false)} />
    </div>
  );
}

function OrderDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["order", id], queryFn: () => api<Order & { nextStatuses: string[]; source: { body: string; createdAt: string } | null }>(`/orders/${id}`) });
  const o = q.data;
  const [items, setItems] = useState<EditItem[]>([]);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (o) { setItems(o.items.map((i) => ({ productId: i.productId, description: i.description, qty: i.qty, unit: i.unit, rate: i.rate, gstRate: i.gstRate }))); setDirty(false); }
  }, [o]);
  const invalidate = () => { qc.invalidateQueries({ queryKey: ["order", id] }); qc.invalidateQueries({ queryKey: ["orders"] }); qc.invalidateQueries({ queryKey: ["products"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); };

  const save = useMutation({ mutationFn: () => put(`/orders/${id}/items`, { items }), onSuccess: invalidate });
  const move = useMutation({ mutationFn: (p: { status: string; allowShortStock?: boolean }) => post(`/orders/${id}/status`, p), onSuccess: invalidate });
  const invoice = useMutation({ mutationFn: () => post<{ id: string }>(`/orders/${id}/invoice`), onSuccess: (inv) => { invalidate(); nav(`/invoices?open=${inv.id}`); } });

  const shortStock = move.error instanceof Error && move.error.message.startsWith("Not enough stock");

  return (
    <Modal open onClose={onClose} wide title={o ? <span className="flex items-center gap-2">{o.number} <Badge value={o.status} /></span> : "Order"}>
      {!o ? <div className="text-sm text-slate-500">Loading…</div> : (
        <div className="space-y-4">
          <div className="grid gap-3 text-sm sm:grid-cols-3">
            <div><div className="text-xs text-slate-500">Customer</div><div className="font-medium">{o.customer.name}</div><div className="text-xs text-slate-500">{phoneFmt(o.customer.phone)}{o.customer.gstin ? ` · ${o.customer.gstin}` : ""}</div></div>
            <div><div className="text-xs text-slate-500">Placed</div><div>{fmtTime(o.createdAt)} via <span className="capitalize">{o.channel}</span></div></div>
            <div><div className="text-xs text-slate-500">Total (incl. GST)</div><div className="text-lg font-semibold">{inr(o.total, true)}</div></div>
          </div>
          {o.source && <div className="wa-bg rounded-lg p-3"><div className="w-fit max-w-[80%] whitespace-pre-wrap rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm">{o.source.body}</div></div>}
          {o.notes && <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Note: {o.notes}</div>}

          {o.status === "draft" ? (
            <ItemsEditor items={items} onChange={(v) => { setItems(v); setDirty(true); }} />
          ) : (
            <table className="w-full rounded-lg border border-slate-200">
              <thead className="bg-slate-50"><tr><th className="th">Item</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">GST</th><th className="th text-right">Amount</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {o.items.map((i) => <tr key={i.id}><td className="td">{i.description}</td><td className="td text-right">{i.qty} {i.unit}</td><td className="td text-right">{inr(i.rate, true)}</td><td className="td text-right">{i.gstRate}%</td><td className="td text-right">{inr(i.amount, true)}</td></tr>)}
              </tbody>
            </table>
          )}

          <ErrorText error={save.error ?? move.error ?? invoice.error} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            <div className="flex gap-2">
              {o.invoice ? (
                <Link className="btn-ghost" to={`/invoices?open=${o.invoice.id}`}><FileText size={14} /> Invoice {o.invoice.number ?? "(draft)"}</Link>
              ) : o.status !== "cancelled" && o.status !== "draft" ? (
                <button className="btn-ghost" onClick={() => invoice.mutate()} disabled={invoice.isPending}><FileText size={14} /> Generate invoice</button>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {o.status === "draft" && dirty && <button className="btn-ghost" onClick={() => save.mutate()} disabled={save.isPending}>Save changes</button>}
              {shortStock && <button className="btn-ghost text-amber-700" onClick={() => move.mutate({ status: "confirmed", allowShortStock: true })}>Confirm anyway</button>}
              {o.nextStatuses.map((s) => (
                <button key={s} className={s === "cancelled" ? "btn-danger" : "btn-primary"} disabled={move.isPending || (dirty && s === "confirmed")}
                  onClick={() => (s !== "cancelled" || confirm("Cancel this order? Reserved stock will be released.")) && move.mutate({ status: s })}>
                  {ACTION_LABEL[s] ?? s}
                </button>
              ))}
            </div>
          </div>
          {dirty && o.status === "draft" && <p className="text-right text-xs text-slate-500">Save changes before confirming.</p>}
        </div>
      )}
    </Modal>
  );
}

function NewOrder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => api<Customer[]>("/customers"), enabled: open });
  const [customerId, setCustomerId] = useState("");
  const [channel, setChannel] = useState("phone");
  const [items, setItems] = useState<EditItem[]>([{ productId: null, description: "", qty: 1, unit: "pcs", rate: 0, gstRate: 0 }]);
  const m = useMutation({
    mutationFn: () => post<{ id: string }>("/orders", { customerId, channel, items }),
    onSuccess: (o) => { qc.invalidateQueries({ queryKey: ["orders"] }); onClose(); nav(`/orders/${o.id}`); },
  });
  return (
    <Modal open={open} onClose={onClose} wide title="New order">
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Customer">
            <select className="input" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">— Select —</option>
              {customers.data?.map((c) => <option key={c.id} value={c.id}>{c.name} ({phoneFmt(c.phone)})</option>)}
            </select>
          </Field>
          <Field label="Channel">
            <select className="input" value={channel} onChange={(e) => setChannel(e.target.value)}>
              {["phone", "counter", "whatsapp", "website"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <ItemsEditor items={items} onChange={setItems} />
        <ErrorText error={m.error} />
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!customerId || !items.length || m.isPending} onClick={() => m.mutate()}>Create draft</button></div>
      </div>
    </Modal>
  );
}
