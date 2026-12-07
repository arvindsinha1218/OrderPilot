import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, CalendarDays, CalendarRange, Globe, MessageCircle, RefreshCw, Send, ShoppingBag, Sparkles, Store, Phone } from "lucide-react";
import { api, fmtTime, inr, post, type SalesSummary } from "../lib/api";
import { Change, PageHeader, WaText } from "../components/ui";

type Turn = { role: "user" | "assistant"; content: string; card?: SalesSummary | null; at: string; engine?: string };
type Reply = { answer: string; card: SalesSummary | null; suggestions: string[]; engine: "ai" | "rules" };

const CHIP_ICONS: Record<string, React.ReactNode> = {
  "Sales today": <CalendarDays size={13} />,
  "Sales this week": <CalendarRange size={13} />,
  "Sales this month": <CalendarDays size={13} />,
  "Top selling items": <BarChart3 size={13} />,
};
const CHANNEL_ICON: Record<string, React.ReactNode> = {
  whatsapp: <MessageCircle size={14} className="text-emerald-600" />,
  phone: <Phone size={14} className="text-sky-600" />,
  counter: <Store size={14} className="text-amber-600" />,
  website: <Globe size={14} className="text-violet-600" />,
};

function SalesCard({ s, compact }: { s: SalesSummary; compact?: boolean }) {
  const tiles: [string, string, number, React.ReactNode][] = [
    ["Total sales", inr(s.totalSales), s.change.sales, <IndianIcon />],
    ["Orders", String(s.orders), s.change.orders, <ShoppingBag size={14} />],
    ["Units sold", String(s.units), s.change.units, <BarChart3 size={14} />],
    ["Avg order value", inr(s.aov), s.change.aov, <Sparkles size={14} />],
  ];
  return (
    <div className={`rounded-xl border border-slate-200 bg-white ${compact ? "p-3" : "p-4"}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className={`font-semibold text-slate-900 ${compact ? "text-sm" : ""}`}>Sales summary — {s.label}</div>
          <div className="text-xs text-slate-500">{new Date(s.asOf).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</div>
        </div>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700">As of {new Date(s.asOf).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
      </div>
      <div className={`mt-3 grid gap-2 ${compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
        {tiles.map(([label, value, change, icon]) => (
          <div key={label} className="rounded-lg border border-slate-100 bg-slate-50/60 p-2.5 text-center">
            <div className="mx-auto mb-1 grid h-6 w-6 place-items-center rounded-md bg-emerald-100 text-emerald-700">{icon}</div>
            <div className="text-[11px] text-slate-500">{label}</div>
            <div className={`font-semibold tabular-nums text-slate-900 ${compact ? "text-sm" : "text-lg"}`}>{value}</div>
            <Change value={change} />
          </div>
        ))}
      </div>
      {s.byChannel.length > 0 && (
        <div className="mt-3">
          <div className="mb-1.5 text-xs font-semibold text-slate-700">Sales by channel</div>
          <ul className="space-y-1.5">
            {s.byChannel.map((c) => (
              <li key={c.channel} className="flex items-center gap-2 text-xs">
                {CHANNEL_ICON[c.channel] ?? <Store size={14} />}
                <span className="w-16 capitalize text-slate-600">{c.channel}</span>
                <div className="h-1.5 flex-1 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${c.share}%` }} /></div>
                <span className="w-24 text-right tabular-nums text-slate-700">{inr(c.amount)} <span className="text-slate-400">({c.share}%)</span></span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function IndianIcon() {
  return <span className="text-xs font-bold">₹</span>;
}

export default function Assistant() {
  const meta = useQuery({ queryKey: ["assistant-meta"], queryFn: () => api<{ suggestions: string[]; ai: boolean }>("/assistant/suggestions") });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const waEndRef = useRef<HTMLDivElement>(null);

  const askM = useMutation({
    mutationFn: (q: string) => post<Reply>("/assistant/ask", { question: q, history: turns.slice(-6).map(({ role, content }) => ({ role, content })) }),
    onSuccess: (r) => setTurns((t) => [...t, { role: "assistant", content: r.answer, card: r.card, at: new Date().toISOString(), engine: r.engine }]),
    onError: (e) => setTurns((t) => [...t, { role: "assistant", content: `Sorry — ${e instanceof Error ? e.message : "something went wrong"}.`, at: new Date().toISOString() }]),
  });

  const ask = (q: string) => {
    if (!q.trim() || askM.isPending) return;
    setTurns((t) => [...t, { role: "user", content: q.trim(), at: new Date().toISOString() }]);
    setText("");
    askM.mutate(q.trim());
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    waEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [turns.length, askM.isPending]);

  const lastUser = [...turns].reverse().find((t) => t.role === "user")?.content;
  const chips = meta.data?.suggestions.slice(0, 4) ?? [];

  return (
    <div>
      <PageHeader
        title="AI Assistant"
        subtitle="Ask about sales, orders, payments and stock. Your registered owner number can ask the same questions on WhatsApp."
        actions={<span className={`rounded-full px-2.5 py-1 text-xs font-medium ${meta.data?.ai ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-600"}`}>{meta.data?.ai ? "✨ Claude AI answers" : "Quick answers (AI not configured)"}</span>}
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        {/* Dashboard chat */}
        <div className="card flex h-[calc(100vh-11rem)] min-h-[520px] flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {turns.length === 0 && (
              <div className="mx-auto mt-10 max-w-md text-center">
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><Sparkles /></div>
                <div className="font-semibold text-slate-900">Ask anything about your business</div>
                <p className="mt-1 text-sm text-slate-500">Try “How much sales today?”, “Who owes me money?” or “Kaunsa item kam stock mein hai?”</p>
              </div>
            )}
            {turns.map((t, i) =>
              t.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[75%] rounded-2xl rounded-br-sm bg-emerald-600 px-4 py-2 text-sm text-white">{t.content}<div className="mt-0.5 text-right text-[10px] text-emerald-100">{fmtTime(t.at)}</div></div>
                </div>
              ) : (
                <div key={i} className="flex gap-2.5">
                  <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-100 text-emerald-700"><Sparkles size={15} /></div>
                  <div className="min-w-0 max-w-[85%] space-y-2">
                    <div className="rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-2.5 text-slate-800"><WaText text={t.content} /></div>
                    {t.card && <SalesCard s={t.card} />}
                    <div className="text-[10px] text-slate-400">{fmtTime(t.at)}{t.engine === "ai" ? " · Claude" : ""}</div>
                  </div>
                </div>
              ),
            )}
            {askM.isPending && <div className="flex gap-2.5"><div className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-100 text-emerald-700"><Sparkles size={15} /></div><div className="rounded-2xl border border-slate-200 px-4 py-2.5 text-sm text-slate-500">Looking at your numbers…</div></div>}
            <div ref={endRef} />
          </div>
          <div className="border-t border-slate-200 p-4">
            <div className="mb-3 flex flex-wrap gap-2">
              {chips.map((c) => <button key={c} className="btn-ghost rounded-full py-1 text-xs" onClick={() => ask(c)}>{CHIP_ICONS[c]}{c}</button>)}
              {lastUser && <button className="btn-ghost rounded-full py-1 text-xs" onClick={() => ask(lastUser)} title="Ask again with fresh data"><RefreshCw size={13} /></button>}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
              <input className="input py-2" placeholder="Ask about sales, payments, stock…" value={text} onChange={(e) => setText(e.target.value)} />
              <button className="btn-primary px-4" disabled={!text.trim() || askM.isPending} aria-label="Send"><Send size={16} /></button>
            </form>
            <p className="mt-2 text-center text-[11px] text-slate-400">Answers come from your OrderPilot data. Double-check important figures.</p>
          </div>
        </div>

        {/* WhatsApp preview */}
        <div className="hidden xl:block">
          <div className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-emerald-700">How it looks on WhatsApp</div>
          <div className="mx-auto w-[340px] rounded-[2.2rem] border-[10px] border-slate-800 bg-slate-800 shadow-xl">
            <div className="overflow-hidden rounded-[1.6rem]">
              <div className="flex items-center gap-2 bg-emerald-700 px-4 py-3 text-white">
                <div className="grid h-8 w-8 place-items-center rounded-full bg-white/20"><MessageCircle size={16} /></div>
                <div><div className="text-sm font-semibold">OrderPilot</div><div className="text-[11px] text-emerald-100">Business account</div></div>
              </div>
              <div className="wa-bg h-[470px] space-y-2 overflow-y-auto p-3">
                {turns.length === 0 && <div className="mx-auto mt-4 w-fit rounded-lg bg-white/90 px-3 py-1.5 text-center text-[11px] text-slate-500">Messages from your owner number are answered here</div>}
                {turns.map((t, i) => (
                  <div key={i} className={`flex ${t.role === "user" ? "justify-end" : ""}`}>
                    <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-slate-800 shadow-sm ${t.role === "user" ? "bg-[#d9fdd3]" : "bg-white"}`}>
                      <WaText text={t.content} />
                      <div className="text-right text-[10px] text-slate-400">{new Date(t.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}{t.role === "user" ? " ✓✓" : ""}</div>
                    </div>
                  </div>
                ))}
                <div ref={waEndRef} />
              </div>
              <div className="flex flex-wrap gap-1.5 bg-[#f0f2f5] p-2">
                {chips.slice(0, 3).map((c) => <button key={c} className="rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] text-emerald-700" onClick={() => ask(c)}>{c}</button>)}
              </div>
            </div>
          </div>
          <p className="mx-auto mt-3 max-w-[340px] text-center text-xs text-slate-500">On WhatsApp, the summary card arrives as formatted text. Add owner numbers in Settings.</p>
        </div>
      </div>
    </div>
  );
}
