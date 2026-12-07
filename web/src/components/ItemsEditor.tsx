import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { api, inr, type Product } from "../lib/api";

export type EditItem = { productId: string | null; description: string; qty: number; unit: string; rate: number; gstRate: number; hint?: string; confidence?: number };

export function useProducts() {
  return useQuery({ queryKey: ["products"], queryFn: () => api<Product[]>("/products") });
}

/** Editable order lines with product picker, stock check and live totals. */
export default function ItemsEditor({ items, onChange }: { items: EditItem[]; onChange: (items: EditItem[]) => void }) {
  const products = useProducts();
  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const set = (i: number, patch: Partial<EditItem>) => onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const subtotal = items.reduce((a, i) => a + i.qty * i.rate, 0);
  const tax = items.reduce((a, i) => a + (i.qty * i.rate * i.gstRate) / 100, 0);

  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[640px]">
          <thead className="bg-slate-50">
            <tr><th className="th">Item</th><th className="th w-24">Qty</th><th className="th w-28">Rate</th><th className="th w-16">GST</th><th className="th w-28 text-right">Amount</th><th className="w-8" /></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((it, i) => {
              const p = it.productId ? byId.get(it.productId) : undefined;
              const short = p && p.stock < it.qty;
              return (
                <tr key={i} className={!it.productId ? "bg-amber-50/50" : ""}>
                  <td className="td">
                    <select
                      className="input"
                      value={it.productId ?? ""}
                      onChange={(e) => {
                        const np = byId.get(e.target.value);
                        set(i, np ? { productId: np.id, description: np.name, unit: np.unit, rate: np.price, gstRate: np.gstRate } : { productId: null });
                      }}
                    >
                      <option value="">— Pick a product —</option>
                      {(products.data ?? []).filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name} ({x.sku})</option>)}
                    </select>
                    <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
                      {it.hint && <span>Customer wrote: “{it.hint}”</span>}
                      {it.confidence !== undefined && it.productId && <span>Match {Math.round(it.confidence * 100)}%</span>}
                      {p && <span className={short ? "font-medium text-red-600" : ""}>{short && <AlertTriangle size={11} className="mr-0.5 inline" />}In stock: {p.stock} {p.unit}</span>}
                    </div>
                  </td>
                  <td className="td">
                    <input className="input" type="number" min={0} step="any" value={it.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} />
                    <div className="mt-1 text-xs text-slate-500">{it.unit}</div>
                  </td>
                  <td className="td"><input className="input" type="number" min={0} step="any" value={it.rate} onChange={(e) => set(i, { rate: Number(e.target.value) })} /></td>
                  <td className="td text-xs">{it.gstRate}%</td>
                  <td className="td text-right tabular-nums">{inr(it.qty * it.rate, true)}</td>
                  <td className="pr-2"><button className="text-slate-400 hover:text-red-600" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <button className="btn-ghost" onClick={() => onChange([...items, { productId: null, description: "", qty: 1, unit: "pcs", rate: 0, gstRate: 0 }])}><Plus size={14} /> Add line</button>
        <div className="text-right text-sm">
          <div className="text-slate-500">Subtotal {inr(subtotal, true)} · GST {inr(tax, true)}</div>
          <div className="text-base font-semibold text-slate-900">Total {inr(subtotal + tax, true)}</div>
        </div>
      </div>
    </div>
  );
}
