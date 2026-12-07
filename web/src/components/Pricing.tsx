import { Check } from "lucide-react";
import type { Plan } from "../lib/api";

/** Plan cards shared by the landing page and the billing page. */
export default function Pricing({ plans, interval, current, action }: {
  plans: Plan[];
  interval: "monthly" | "yearly";
  current?: string | null;
  action: (p: Plan) => React.ReactNode;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {plans.map((p) => {
        const featured = p.id === "growth";
        const price = interval === "yearly" ? Math.round(p.priceYearly / 12) : p.priceMonthly;
        return (
          <div key={p.id} className={`card relative flex flex-col p-5 ${featured ? "border-emerald-500 ring-2 ring-emerald-500" : ""}`}>
            {featured && <span className="absolute -top-3 left-5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">Most popular</span>}
            {current === p.id && <span className="absolute -top-3 right-5 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white">Current plan</span>}
            <div className="text-lg font-semibold text-slate-900">{p.name}</div>
            <div className="text-sm text-slate-500">{p.tagline}</div>
            <div className="mt-4 flex items-baseline gap-1">
              <span className="text-3xl font-bold text-slate-900">₹{price.toLocaleString("en-IN")}</span>
              <span className="text-sm text-slate-500">/ month</span>
            </div>
            <div className="text-xs text-slate-500">{interval === "yearly" ? `₹${p.priceYearly.toLocaleString("en-IN")} billed yearly (2 months free)` : "billed monthly · + GST"}</div>
            <ul className="mt-4 flex-1 space-y-2 text-sm text-slate-700">
              {p.highlights.map((h) => <li key={h} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />{h}</li>)}
            </ul>
            <div className="mt-5">{action(p)}</div>
          </div>
        );
      })}
    </div>
  );
}
