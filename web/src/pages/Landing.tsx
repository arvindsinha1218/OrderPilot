import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BellRing, Bot, Boxes, FileSpreadsheet, FileText, MessageCircle, Play, Sparkles, Zap } from "lucide-react";
import { api, startDemo, type Plan } from "../lib/api";
import Pricing from "../components/Pricing";

const FEATURES = [
  { icon: MessageCircle, title: "Reads WhatsApp orders", body: "“Bhai 5 box parle g aur 2 ctn tata salt bhej do” becomes clean order lines matched to your catalog, with no retyping." },
  { icon: Boxes, title: "Checks stock instantly", body: "Every line shows what's in stock. Confirming an order reserves the goods, and low-stock items are flagged." },
  { icon: FileText, title: "GST invoices in one click", body: "CGST/SGST or IGST worked out automatically, HSN codes, and a UPI QR. The invoice goes to the customer on WhatsApp." },
  { icon: BellRing, title: "Gets you paid", body: "Track part payments and overdue bills, and send a polite WhatsApp reminder in one tap." },
  { icon: Sparkles, title: "AI business assistant", body: "Ask “aaj ki sales kitni hai?” or “who owes me money?” on the dashboard or from your own WhatsApp." },
  { icon: FileSpreadsheet, title: "Works with Tally & Excel", body: "Export sales vouchers to Tally Prime, plus the sales register and HSN summary for GST returns." },
];

const STEPS = [
  ["Customer sends an order on WhatsApp", "In any format: a list, Hinglish, typos, “x 20”."],
  ["OrderPilot drafts the order", "Items matched, stock checked, customer gets an instant acknowledgement."],
  ["You confirm, dispatch and invoice", "The customer is updated on WhatsApp at every step."],
  ["Payment collected", "UPI QR on the invoice, reminders for overdue bills, exports to Tally."],
];

export default function Landing() {
  const nav = useNavigate();
  const [interval, setInterval] = useState<"monthly" | "yearly">("monthly");
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const plans = useQuery({ queryKey: ["plans"], queryFn: () => api<{ plans: Plan[]; trialDays: number }>("/billing/plans") });

  async function demo(to = "/demo-phone") {
    setStarting(true); setErr(null);
    try { await startDemo(); nav(to); } catch (e) { setErr(e instanceof Error ? e.message : "Could not start the demo"); setStarting(false); }
  }

  const DemoButton = ({ big }: { big?: boolean }) => (
    <button className={`btn-primary whitespace-nowrap ${big ? "px-5 py-2.5 text-base" : ""}`} disabled={starting} onClick={() => demo()}>
      <Play size={big ? 18 : 15} /> {starting ? "Setting up…" : big ? "Try the live demo" : <><span className="sm:hidden">Live demo</span><span className="hidden sm:inline">Try the live demo</span></>}
    </button>
  );

  return (
    <div className="bg-white">
      <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex shrink-0 items-center gap-2 font-semibold text-slate-900"><span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white"><MessageCircle size={18} /></span> OrderPilot</div>
          <nav className="flex items-center gap-2 text-sm">
            <a href="#pricing" className="hidden px-3 text-slate-600 hover:text-slate-900 sm:block">Pricing</a>
            <Link to="/login" className="btn-ghost whitespace-nowrap">Sign in</Link>
            <DemoButton />
          </nav>
        </div>
      </header>

      <section className="bg-gradient-to-b from-emerald-50 to-white">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 py-16 lg:grid-cols-2">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800"><Zap size={13} /> For wholesalers, distributors & retailers</span>
            <h1 className="mt-4 text-3xl font-bold sm:text-4xl leading-tight text-slate-900 lg:text-5xl">WhatsApp orders to invoices and payments, without retyping.</h1>
            <p className="mt-4 text-lg text-slate-600">Your customers keep ordering on WhatsApp. OrderPilot reads every message, checks stock, drafts the order, raises the GST invoice and follows up for payment.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <DemoButton big />
              <Link to="/signup" className="btn-ghost px-5 py-2.5 text-base">Start {plans.data?.trialDays ?? 14}-day free trial <ArrowRight size={16} /></Link>
            </div>
            {err && <p className="mt-3 text-sm text-red-600">{err}</p>}
            <p className="mt-3 text-sm text-slate-500">The demo opens a sample distributor with 6 weeks of orders. Send it a WhatsApp order from the phone simulator and watch it work.</p>
          </div>
          <div className="relative mx-auto w-full max-w-[min(24rem,100%)]">
            <div className="rounded-[2rem] border-[10px] border-slate-800 bg-slate-800 shadow-2xl">
              <div className="overflow-hidden rounded-[1.4rem]">
                <div className="flex items-center gap-2 bg-emerald-700 px-4 py-3 text-white"><div className="grid h-8 w-8 place-items-center rounded-full bg-white/20"><MessageCircle size={16} /></div><div className="text-sm font-semibold">Shree Ganesh Traders</div></div>
                <div className="wa-bg space-y-2 p-3 text-sm">
                  <div className="ml-auto w-fit max-w-[85%] rounded-lg bg-[#d9fdd3] px-3 py-1.5 shadow-sm">Bhai 5 box parle g, 3 box maggi aur 2 carton tata salt bhej do</div>
                  <div className="w-fit max-w-[90%] rounded-lg bg-white px-3 py-1.5 shadow-sm">🙏 Thanks! We received your order <b>SO-0142</b>:<br />• Parle-G Biscuit 800g × 5 box<br />• Maggi Noodles 70g × 3 box<br />• Tata Salt 1kg × 2 carton<br />Estimated total: <b>₹7,898</b> (incl. GST)</div>
                  <div className="w-fit max-w-[90%] rounded-lg bg-white px-3 py-1.5 shadow-sm">🚚 Your order <b>SO-0142</b> has been dispatched.</div>
                  <div className="w-fit max-w-[90%] rounded-lg bg-white px-3 py-1.5 shadow-sm">🧾 Invoice <b>SGT/26-27/0118</b><br />Amount: <b>₹7,898</b> · Pay by UPI to <b>shreeganesh@okhdfcbank</b></div>
                </div>
              </div>
            </div>
            <div className="absolute -left-6 bottom-10 hidden rounded-xl border border-slate-200 bg-white p-3 shadow-lg sm:block">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700"><Bot size={14} className="text-emerald-600" /> Order drafted automatically</div>
              <div className="mt-1 text-xs text-slate-500">3 items matched · stock OK</div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-14">
        <h2 className="text-center text-2xl font-bold text-slate-900">From message to money in four steps</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-4">
          {STEPS.map(([t, b], i) => (
            <div key={t} className="card p-5">
              <div className="grid h-8 w-8 place-items-center rounded-full bg-emerald-600 text-sm font-bold text-white">{i + 1}</div>
              <div className="mt-3 font-semibold text-slate-900">{t}</div>
              <div className="mt-1 text-sm text-slate-600">{b}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-slate-50">
        <div className="mx-auto max-w-6xl px-6 py-14">
          <h2 className="text-center text-2xl font-bold text-slate-900">WhatsApp, AI, inventory and billing in one place</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="card p-5">
                <f.icon className="text-emerald-600" size={22} />
                <div className="mt-3 font-semibold text-slate-900">{f.title}</div>
                <div className="mt-1 text-sm text-slate-600">{f.body}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-6 py-14">
        <h2 className="text-center text-2xl font-bold text-slate-900">Simple monthly plans</h2>
        <p className="mt-2 text-center text-slate-600">{plans.data?.trialDays ?? 14}-day free trial on Growth. No card needed to try the demo.</p>
        <div className="mt-6 flex justify-center">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 text-sm">
            {(["monthly", "yearly"] as const).map((i) => <button key={i} onClick={() => setInterval(i)} className={`rounded-md px-3 py-1 capitalize ${interval === i ? "bg-white font-medium shadow" : "text-slate-600"}`}>{i}</button>)}
          </div>
        </div>
        <div className="mt-8">
          {plans.data && <Pricing plans={plans.data.plans} interval={interval} action={(p) => <Link to="/signup" className={p.id === "growth" ? "btn-primary w-full" : "btn-ghost w-full"}>Start free trial</Link>} />}
        </div>
      </section>

      <section className="bg-emerald-700">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-10 text-white">
          <div><div className="text-xl font-semibold">See it with your own orders in 2 minutes.</div><div className="text-emerald-100">Open the demo, send a WhatsApp-style order, and watch the invoice appear.</div></div>
          <button className="btn bg-white px-5 py-2.5 text-base text-emerald-800 hover:bg-emerald-50" disabled={starting} onClick={() => demo()}><Play size={18} /> {starting ? "Setting up…" : "Try the live demo"}</button>
        </div>
      </section>
      <footer className="py-6 text-center text-xs text-slate-400">© {new Date().getFullYear()} OrderPilot</footer>
    </div>
  );
}
