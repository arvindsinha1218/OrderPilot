import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { api, inr, phoneFmt, post, put, type Customer } from "../lib/api";
import { Empty, ErrorText, Field, Modal, PageHeader } from "../components/ui";

export default function Customers() {
  const q = useQuery({ queryKey: ["customers"], queryFn: () => api<Customer[]>("/customers") });
  const [edit, setEdit] = useState<Partial<Customer> | null>(null);
  const [search, setSearch] = useState("");
  const rows = (q.data ?? []).filter((c) => !search || `${c.name} ${c.phone} ${c.gstin ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const total = rows.reduce((a, c) => a + (c.outstanding ?? 0), 0);

  return (
    <div>
      <PageHeader title="Customers" subtitle={`${rows.length} customers · ${inr(total)} outstanding. New WhatsApp senders are added automatically.`} actions={<button className="btn-primary" onClick={() => setEdit({})}><Plus size={15} /> Add customer</button>} />
      <input className="input mb-4 max-w-sm" placeholder="Search name, phone, GSTIN…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">Customer</th><th className="th">GSTIN / State</th><th className="th text-right">Orders</th><th className="th text-right">Credit</th><th className="th text-right">Outstanding</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((c) => (
              <tr key={c.id}>
                <td className="td"><div className="font-medium text-slate-900">{c.name}</div><div className="text-xs text-slate-500">{phoneFmt(c.phone)}</div></td>
                <td className="td text-xs"><div>{c.gstin ?? <span className="text-slate-400">Unregistered</span>}</div><div className="text-slate-500">{c.state ?? "—"}</div></td>
                <td className="td text-right">{c._count?.orders ?? 0}</td>
                <td className="td text-right text-xs">{c.creditDays} days{c.creditLimit ? ` · ${inr(c.creditLimit)}` : ""}</td>
                <td className="td text-right tabular-nums">{inr(c.outstanding)}{!!c.overdue && <div className="text-xs text-red-600">{inr(c.overdue)} overdue</div>}</td>
                <td className="td text-right"><button className="btn-ghost py-1" onClick={() => setEdit(c)}><Pencil size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No customers yet.</Empty>}
      </div>
      {edit && <CustomerForm initial={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function CustomerForm({ initial, onClose }: { initial: Partial<Customer>; onClose: () => void }) {
  const qc = useQueryClient();
  const states = useQuery({ queryKey: ["settings"], queryFn: () => api<{ states: string[] }>("/settings") });
  const [f, setF] = useState({ name: initial.name ?? "", phone: initial.phone ?? "", gstin: initial.gstin ?? "", state: initial.state ?? "", address: initial.address ?? "", creditDays: initial.creditDays ?? 15, creditLimit: initial.creditLimit ?? 0 });
  const m = useMutation({
    mutationFn: () => (initial.id ? put(`/customers/${initial.id}`, f) : post("/customers", f)),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["customers"] }); onClose(); },
  });
  const set = (k: string, num = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });
  return (
    <Modal open onClose={onClose} title={initial.id ? "Edit customer" : "Add customer"}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Field label="Business / customer name"><input className="input" value={f.name} onChange={set("name")} /></Field></div>
        <Field label="WhatsApp number"><input className="input" value={f.phone} onChange={set("phone")} placeholder="98123 45678" /></Field>
        <Field label="GSTIN" hint="State is taken from the GSTIN"><input className="input uppercase" value={f.gstin} onChange={set("gstin")} /></Field>
        <Field label="State">
          <select className="input" value={f.state} onChange={set("state")}><option value="">—</option>{states.data?.states.map((s) => <option key={s}>{s}</option>)}</select>
        </Field>
        <Field label="Credit period (days)"><input className="input" type="number" value={f.creditDays} onChange={set("creditDays", true)} /></Field>
        <div className="col-span-2"><Field label="Address"><input className="input" value={f.address} onChange={set("address")} /></Field></div>
      </div>
      <div className="mt-4"><ErrorText error={m.error} /></div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Save</button></div>
    </Modal>
  );
}
