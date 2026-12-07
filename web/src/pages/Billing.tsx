import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, fmtDate, post, type Plan } from "../lib/api";
import Pricing from "../components/Pricing";
import { ErrorText, PageHeader } from "../components/ui";

type B = {
  plan: Plan["id"]; active: boolean; status: string; interval: "monthly" | "yearly"; currentPeriodEnd: string | null; isDemo: boolean; gateway: "mock" | "razorpay";
  usage: { orders: { used: number; limit: number | null }; aiQuestions: { used: number; limit: number } };
  plans: Plan[];
};

const STATUS_TEXT: Record<string, string> = {
  trialing: "Free trial", active: "Active", pending: "Payment retrying", halted: "Payment failed", cancelled: "Cancelled (access until period end)",
};

export default function Billing() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["billing"], queryFn: () => api<B>("/billing") });
  const [interval, setInterval] = useState<"monthly" | "yearly">("monthly");
  const sub = useMutation({
    mutationFn: (plan: string) => post<{ activated: boolean; checkoutUrl?: string }>("/billing/subscribe", { plan, interval }),
    onSuccess: (r) => {
      if (r.checkoutUrl) location.href = r.checkoutUrl; // Razorpay hosted mandate page; activation arrives by webhook
      else { qc.invalidateQueries({ queryKey: ["billing"] }); qc.invalidateQueries({ queryKey: ["me"] }); }
    },
  });
  const cancel = useMutation({ mutationFn: () => post("/billing/cancel"), onSuccess: () => qc.invalidateQueries({ queryKey: ["billing"] }) });
  const b = q.data;
  if (!b) return <div className="text-sm text-slate-500">Loading…</div>;
  const current = b.plans.find((p) => p.id === b.plan);
  const pct = (u: number, l: number | null) => (l ? Math.min(100, Math.round((u / l) * 100)) : 0);

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Billing & plan" subtitle={b.gateway === "mock" ? "Test mode: choosing a plan activates it instantly, no payment taken." : "Payments by Razorpay (UPI AutoPay, cards, netbanking)."} />

      {b.isDemo && <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">This is a demo workspace on the Pro plan. <Link to="/signup" className="font-medium underline">Create your account</Link> to start a real trial.</div>}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card p-5">
          <div className="text-xs font-medium uppercase text-slate-500">Current plan</div>
          <div className="mt-1 text-2xl font-semibold text-slate-900">{current?.name ?? b.plan}</div>
          <div className={`mt-1 text-sm ${b.active ? "text-emerald-700" : "text-red-600"}`}>{b.active ? STATUS_TEXT[b.status] ?? b.status : "Inactive: choose a plan below"}</div>
          {b.currentPeriodEnd && <div className="mt-1 text-xs text-slate-500">{b.status === "trialing" ? "Trial ends" : b.status === "cancelled" ? "Access until" : "Renews"} {fmtDate(b.currentPeriodEnd)}</div>}
          {b.status === "active" && !b.isDemo && <button className="mt-3 text-xs text-slate-500 underline hover:text-red-600" onClick={() => confirm("Cancel at the end of the current period?") && cancel.mutate()}>Cancel subscription</button>}
        </div>
        <Usage label="Orders this month" used={b.usage.orders.used} limit={b.usage.orders.limit} pct={pct(b.usage.orders.used, b.usage.orders.limit)} />
        <Usage label="AI assistant questions this month" used={b.usage.aiQuestions.used} limit={b.usage.aiQuestions.limit || null} pct={pct(b.usage.aiQuestions.used, b.usage.aiQuestions.limit)}
          note={b.usage.aiQuestions.limit === 0 ? "Not included in Starter: quick answers only" : undefined} />
      </div>

      <div className="flex justify-center">
        <div className="inline-flex rounded-lg bg-slate-100 p-1 text-sm">
          {(["monthly", "yearly"] as const).map((i) => <button key={i} onClick={() => setInterval(i)} className={`rounded-md px-3 py-1 capitalize ${interval === i ? "bg-white font-medium shadow" : "text-slate-600"}`}>{i}</button>)}
        </div>
      </div>
      <Pricing plans={b.plans} interval={interval} current={b.active ? b.plan : null} action={(p) => {
        const isCurrent = b.active && b.status === "active" && b.plan === p.id && b.interval === interval;
        return (
          <button className={p.id === "growth" ? "btn-primary w-full" : "btn-ghost w-full"} disabled={isCurrent || b.isDemo || sub.isPending} onClick={() => sub.mutate(p.id)}>
            {isCurrent ? "Current plan" : b.status === "trialing" && b.plan === p.id ? `Subscribe to ${p.name}` : `Switch to ${p.name}`}
          </button>
        );
      }} />
      <ErrorText error={sub.error ?? cancel.error} />
    </div>
  );
}

function Usage({ label, used, limit, pct, note }: { label: string; used: number; limit: number | null; pct: number; note?: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs font-medium uppercase text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{used.toLocaleString("en-IN")}<span className="text-base font-normal text-slate-500"> / {limit ? limit.toLocaleString("en-IN") : "unlimited"}</span></div>
      {limit ? <div className="mt-2 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${pct >= 90 ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${pct}%` }} /></div> : null}
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </div>
  );
}
