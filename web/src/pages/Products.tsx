import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PackagePlus, Pencil, Plus } from "lucide-react";
import { inr, post, put, type Product } from "../lib/api";
import { useProducts } from "../components/ItemsEditor";
import { Empty, ErrorText, Field, Modal, PageHeader } from "../components/ui";

const BLANK = { sku: "", name: "", aliases: "", unit: "pcs", price: 0, gstRate: 18, hsn: "", stock: 0, lowStockAt: 10, active: true };

export default function Products() {
  const q = useProducts();
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Partial<Product> | null>(null);
  const [adjust, setAdjust] = useState<Product | null>(null);
  const rows = (q.data ?? []).filter((p) => !search || `${p.name} ${p.sku} ${p.aliases}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div>
      <PageHeader title="Items & Stock" subtitle="Aliases are the names customers use on WhatsApp. They help the order reader match items." actions={<button className="btn-primary" onClick={() => setEdit(BLANK)}><Plus size={15} /> Add item</button>} />
      <input className="input mb-4 max-w-sm" placeholder="Search items…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="card overflow-x-auto">
        <table className="w-full">
          <thead className="border-b border-slate-200 bg-slate-50"><tr><th className="th">Item</th><th className="th">Aliases</th><th className="th text-right">Price</th><th className="th text-right">GST</th><th className="th text-right">Stock</th><th className="th" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((p) => (
              <tr key={p.id} className={p.active ? "" : "opacity-50"}>
                <td className="td"><div className="font-medium text-slate-900">{p.name}</div><div className="text-xs text-slate-500">{p.sku}{p.hsn ? ` · HSN ${p.hsn}` : ""}</div></td>
                <td className="td max-w-xs truncate text-xs text-slate-500">{p.aliases}</td>
                <td className="td text-right tabular-nums">{inr(p.price, true)}<span className="text-xs text-slate-400">/{p.unit}</span></td>
                <td className="td text-right">{p.gstRate}%</td>
                <td className={`td text-right tabular-nums ${p.stock <= p.lowStockAt ? "font-semibold text-red-600" : ""}`}>{p.stock} {p.unit}</td>
                <td className="td whitespace-nowrap text-right">
                  <button className="btn-ghost mr-1 py-1" onClick={() => setAdjust(p)}><PackagePlus size={14} /> Stock</button>
                  <button className="btn-ghost py-1" onClick={() => setEdit(p)}><Pencil size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty>No items yet.</Empty>}
      </div>
      {edit && <ProductForm initial={edit} onClose={() => setEdit(null)} />}
      {adjust && <AdjustStock p={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}

function ProductForm({ initial, onClose }: { initial: Partial<Product>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ ...BLANK, ...initial, hsn: initial.hsn ?? "" });
  const m = useMutation({
    mutationFn: () => {
      const { id: _id, ...body } = f as typeof f & { id?: string };
      return initial.id ? put(`/products/${initial.id}`, body) : post("/products", body);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["products"] }); onClose(); },
  });
  const set = (k: string, num = false) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: num ? Number(e.target.value) : e.target.value });
  return (
    <Modal open onClose={onClose} title={initial.id ? "Edit item" : "Add item"}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="SKU / code"><input className="input" value={f.sku} onChange={set("sku")} /></Field>
        <Field label="Unit"><input className="input" value={f.unit} onChange={set("unit")} placeholder="box, kg, carton…" /></Field>
        <div className="col-span-2"><Field label="Name"><input className="input" value={f.name} onChange={set("name")} /></Field></div>
        <div className="col-span-2"><Field label="Aliases (comma-separated)" hint="e.g. parle g, parleg, glucose biscuit"><input className="input" value={f.aliases} onChange={set("aliases")} /></Field></div>
        <Field label="Price (excl. GST)"><input className="input" type="number" value={f.price} onChange={set("price", true)} /></Field>
        <Field label="GST rate">
          <select className="input" value={f.gstRate} onChange={set("gstRate", true)}>{[0, 0.25, 3, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</select>
        </Field>
        <Field label="HSN code"><input className="input" value={f.hsn} onChange={set("hsn")} /></Field>
        <Field label="Reorder level"><input className="input" type="number" value={f.lowStockAt} onChange={set("lowStockAt", true)} /></Field>
        {!initial.id && <Field label="Opening stock"><input className="input" type="number" value={f.stock} onChange={set("stock", true)} /></Field>}
        <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active (available for orders)</label>
      </div>
      <div className="mt-4"><ErrorText error={m.error} /></div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Save</button></div>
    </Modal>
  );
}

function AdjustStock({ p, onClose }: { p: Product; onClose: () => void }) {
  const qc = useQueryClient();
  const [delta, setDelta] = useState("");
  const m = useMutation({ mutationFn: () => post(`/products/${p.id}/adjust`, { delta: Number(delta) }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["products"] }); onClose(); } });
  return (
    <Modal open onClose={onClose} title={`Adjust stock — ${p.name}`}>
      <p className="mb-3 text-sm text-slate-600">Current stock: <b>{p.stock} {p.unit}</b>. Enter a positive number for goods received, a negative number for damage or returns.</p>
      <Field label={`Change (${p.unit})`}><input className="input" type="number" autoFocus value={delta} onChange={(e) => setDelta(e.target.value)} /></Field>
      {Number(delta) !== 0 && delta !== "" && <p className="mt-2 text-sm text-slate-500">New stock: {p.stock + Number(delta)} {p.unit}</p>}
      <div className="mt-3"><ErrorText error={m.error} /></div>
      <div className="mt-4 flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!Number(delta) || m.isPending} onClick={() => m.mutate()}>Update stock</button></div>
    </Modal>
  );
}
