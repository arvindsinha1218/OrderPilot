import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, IndianRupee, MessageCircle, Package, ShoppingCart, Wallet } from "lucide-react";
import { api, fmtTime, inr, type SalesSummary } from "../lib/api";
import { Badge, Change, Empty, PageHeader, Stat } from "../components/ui";

type Dash = {
  today: SalesSummary;
  month: SalesSummary;
  receivables: { total: number; overdue: number; openInvoices: number; buckets: Record<string, number>; topDebtors: { name: string; due: number; overdue: number }[] };
  lowStock: { sku: string; name: string; stock: number; unit: string; reorderAt: number }[];
  pipeline: { orders: Record<string, { count: number; value: number }>; messagesAwaitingReview: number };
  daily: { date: string; sales: number; orders: number }[];
  recentOrders: { id: string; number: string; status: string; total: number; createdAt: string; customer: { name: string } }[];
};

const BUCKETS: [string, string][] = [["current", "Not due"], ["d1_15", "1–15 days"], ["d16_30", "16–30 days"], ["d31_60", "31–60 days"], ["d60plus", "60+ days"]];

export default function Dashboard() {
  const { data: d } = useQuery({ queryKey: ["dashboard"], queryFn: () => api<Dash>("/dashboard") });
  if (!d) return <div className="text-sm text-slate-500">Loading…</div>;
  const p = (k: string) => d.pipeline.orders[k]?.count ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" subtitle={`As of ${fmtTime(d.today.asOf)}`} actions={<Link className="btn-primary" to="/inbox"><MessageCircle size={15} /> Open inbox ({d.pipeline.messagesAwaitingReview})</Link>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Sales today" icon={<IndianRupee size={16} />} value={inr(d.today.totalSales)} hint={<><Change value={d.today.change.sales} /> vs yesterday</>} />
        <Stat label="Orders today" icon={<ShoppingCart size={16} />} value={d.today.orders} hint={<><Change value={d.today.change.orders} /> · AOV {inr(d.today.aov)}</>} />
        <Stat label="Sales this month" icon={<IndianRupee size={16} />} value={inr(d.month.totalSales)} hint={<><Change value={d.month.change.sales} /> vs same days last month</>} />
        <Stat label="Receivables" icon={<Wallet size={16} />} tone={d.receivables.overdue ? "red" : "slate"} value={inr(d.receivables.total)} hint={`${inr(d.receivables.overdue)} overdue · ${d.receivables.openInvoices} invoices`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4 lg:col-span-2">
          <div className="mb-3 text-sm font-semibold text-slate-800">Confirmed sales — last 14 days</div>
          <div className="h-60">
            <ResponsiveContainer>
              <BarChart data={d.daily}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(8)} tick={{ fontSize: 11, fill: "#64748b" }} />
                <YAxis tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} tick={{ fontSize: 11, fill: "#64748b" }} width={40} />
                <Tooltip formatter={(v) => inr(Number(v))} labelFormatter={(l) => new Date(String(l)).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} />
                <Bar dataKey="sales" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <div className="mb-3 text-sm font-semibold text-slate-800">Order pipeline</div>
          <ul className="space-y-2 text-sm">
            {[["draft", "Drafts to confirm"], ["confirmed", "To pack"], ["packed", "To dispatch"], ["dispatched", "Out for delivery"]].map(([k, l]) => (
              <li key={k}>
                <Link to={`/orders?status=${k}`} className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-slate-50">
                  <span className="flex items-center gap-2"><Badge value={k} /> <span className="text-slate-600">{l}</span></span>
                  <span className="font-semibold tabular-nums">{p(k)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-slate-100 pt-3 text-sm font-semibold text-slate-800">Sales by channel (month)</div>
          <ul className="mt-2 space-y-2">
            {d.month.byChannel.map((c) => (
              <li key={c.channel} className="text-sm">
                <div className="flex justify-between"><span className="capitalize text-slate-600">{c.channel}</span><span className="tabular-nums">{inr(c.amount)} <span className="text-xs text-slate-400">({c.share}%)</span></span></div>
                <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${c.share}%` }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card p-4">
          <div className="mb-3 text-sm font-semibold text-slate-800">Receivables ageing</div>
          <ul className="space-y-1.5 text-sm">
            {BUCKETS.map(([k, l]) => (
              <li key={k} className="flex justify-between"><span className="text-slate-600">{l}</span><span className={`tabular-nums ${k !== "current" && d.receivables.buckets[k] ? "text-red-600" : ""}`}>{inr(d.receivables.buckets[k])}</span></li>
            ))}
          </ul>
          <div className="mt-4 border-t border-slate-100 pt-3 text-xs font-semibold uppercase text-slate-500">Top outstanding</div>
          <ul className="mt-1 space-y-1 text-sm">
            {d.receivables.topDebtors.map((t) => <li key={t.name} className="flex justify-between"><span className="truncate text-slate-600">{t.name}</span><span className="tabular-nums">{inr(t.due)}</span></li>)}
          </ul>
        </div>
        <div className="card p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800"><AlertTriangle size={15} className="text-amber-500" /> Low stock</div>
          {d.lowStock.length === 0 ? <Empty>All items above reorder level.</Empty> : (
            <ul className="space-y-1.5 text-sm">
              {d.lowStock.slice(0, 8).map((s) => <li key={s.sku} className="flex justify-between"><span className="truncate text-slate-600">{s.name}</span><span className="tabular-nums text-red-600">{s.stock} {s.unit}</span></li>)}
            </ul>
          )}
        </div>
        <div className="card p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800"><Package size={15} /> Recent orders</div>
          <ul className="divide-y divide-slate-100 text-sm">
            {d.recentOrders.map((o) => (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="flex items-center justify-between gap-2 py-1.5 hover:text-emerald-700">
                  <span className="min-w-0"><span className="font-medium">{o.number}</span> <span className="truncate text-slate-500">{o.customer.name}</span></span>
                  <span className="flex shrink-0 items-center gap-2"><span className="tabular-nums">{inr(o.total)}</span><Badge value={o.status} /></span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
