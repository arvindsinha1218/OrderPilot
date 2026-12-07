import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CheckCircle2, Circle, FileText, IndianRupee, MessageCircle, PackageCheck, Send, Sparkles, Truck, UserRound } from "lucide-react";
import { api, inr, phoneFmt, post, type Customer, type Order, type ParseResult } from "../lib/api";
import { Badge, PageHeader, WaText } from "../components/ui";

type Persona = { key: string; label: string; phone: string; name?: string; owner?: boolean };
type Thread = { id: string; direction: string; body: string; createdAt: string; status: string }[];
type SimResult = { kind: "order"; parsed: ParseResult; order: Order | null; message: { id: string } } | { kind: "assistant"; reply: { answer: string } | null };

const CUSTOMER_SAMPLES = [
  "Bhai 5 box parle g, 3 box maggi aur 2 carton tata salt bhej do",
  "1. Fortune oil - 4 ctn\n2. Aashirvaad atta 10kg - 6 bag\n3. surf excel 24 pkt",
  "maggie x 20, 2 dozen amul butter, 10 red label chai",
  "Payment done via GPay, ref 4417 🙏",
];
const OWNER_SAMPLES = ["Aaj ki sales kitni hai?", "Who owes me money?", "Low stock items", "Sales this week"];

export default function DemoPhone() {
  const qc = useQueryClient();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => api<Customer[]>("/customers") });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api<{ org: { ownerPhones: string } }>("/settings") });
  const ownerPhone = settings.data?.org.ownerPhones.split(",")[0]?.replace(/\D/g, "") ?? "";

  const personas: Persona[] = [
    ...(customers.data ?? []).filter((c) => c.phone !== "919811122233").slice(0, 6).map((c) => ({ key: c.id, label: c.name, phone: c.phone })),
    { key: "new", label: "New customer (Laxmi Stores)", phone: "919811122233", name: "Laxmi Stores" },
    ...(ownerPhone ? [{ key: "owner", label: "You, the owner (AI assistant)", phone: ownerPhone, owner: true }] : []),
  ];
  const [key, setKey] = useState("new");
  const persona = personas.find((p) => p.key === key) ?? personas[0];
  const [text, setText] = useState(CUSTOMER_SAMPLES[0]);
  const [last, setLast] = useState<SimResult | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const thread = useQuery({
    queryKey: ["sim-thread", persona?.phone],
    queryFn: () => api<Thread>(`/messages/thread?phone=${persona!.phone}`),
    enabled: !!persona,
    refetchInterval: 4000,
  });
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [thread.data?.length]);
  useEffect(() => { setText(persona?.owner ? OWNER_SAMPLES[0] : CUSTOMER_SAMPLES[0]); }, [persona?.owner]);

  const refreshAll = () => ["sim-thread", "messages", "orders", "order", "dashboard", "invoices", "customers"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const send = useMutation({
    mutationFn: () => post<SimResult>("/messages/simulate", { phone: persona!.phone, name: persona!.name, body: text }),
    onSuccess: (r) => { setLast(r); if (r.kind === "order" && r.order) setOrderId(r.order.id); setText(""); refreshAll(); },
  });

  return (
    <div>
      <PageHeader
        title="Demo phone"
        subtitle="Play the customer: send a WhatsApp order and watch OrderPilot handle it. Replies here are what your customer would receive."
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_1fr]">
        {/* Phone */}
        <div className="min-w-0">
          <label className="mb-2 flex items-center gap-2 text-sm text-slate-600">
            <UserRound size={15} /> Chatting as
            <select className="input w-auto min-w-0 flex-1" value={key} onChange={(e) => { setKey(e.target.value); setLast(null); }}>
              {personas.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
            </select>
          </label>
          <div className="mx-auto w-full max-w-[360px] rounded-[2.2rem] border-[10px] border-slate-800 bg-slate-800 shadow-xl">
            <div className="overflow-hidden rounded-[1.6rem]">
              <div className="flex items-center gap-2 bg-emerald-700 px-4 py-3 text-white">
                <div className="grid h-8 w-8 place-items-center rounded-full bg-white/20"><MessageCircle size={16} /></div>
                <div className="min-w-0"><div className="truncate text-sm font-semibold">Shree Ganesh Traders</div><div className="text-[11px] text-emerald-100">{persona ? `you are ${phoneFmt(persona.phone)}` : ""}</div></div>
              </div>
              <div className="wa-bg h-[440px] space-y-2 overflow-y-auto p-3">
                {(thread.data ?? []).length === 0 && <div className="mx-auto mt-4 w-fit rounded-lg bg-white/90 px-3 py-1.5 text-center text-[11px] text-slate-500">Send a message to start</div>}
                {thread.data?.map((m) => (
                  // On the customer's phone, their messages are on the right.
                  <div key={m.id} className={`flex ${m.direction === "in" ? "justify-end" : ""}`}>
                    <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-slate-800 shadow-sm ${m.direction === "in" ? "bg-[#d9fdd3]" : "bg-white"}`}>
                      <WaText text={m.body} />
                      <div className="text-right text-[10px] text-slate-400">{new Date(m.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}{m.direction === "in" ? " ✓✓" : ""}</div>
                    </div>
                  </div>
                ))}
                {send.isPending && <div className="w-fit rounded-lg bg-white px-3 py-1.5 text-xs text-slate-400 shadow-sm">typing…</div>}
                <div ref={endRef} />
              </div>
              <div className="flex flex-wrap gap-1.5 bg-[#f0f2f5] px-2 pt-2">
                {(persona?.owner ? OWNER_SAMPLES : CUSTOMER_SAMPLES).map((s) => (
                  <button key={s} onClick={() => setText(s)} className="max-w-full truncate rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] text-emerald-700">{s.split("\n")[0]}</button>
                ))}
              </div>
              <form className="flex items-end gap-2 bg-[#f0f2f5] p-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send.mutate(); }}>
                <textarea className="input min-h-10 flex-1 resize-none rounded-2xl" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" />
                <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-white disabled:opacity-50" disabled={!text.trim() || send.isPending} aria-label="Send"><Send size={16} /></button>
              </form>
            </div>
          </div>
        </div>

        {/* What happened */}
        <div className="min-w-0 space-y-4">
          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2 font-semibold text-slate-900"><Bot size={18} className="text-emerald-600" /> What OrderPilot did</div>
            {!last ? (
              <p className="text-sm text-slate-500">Send a message from the phone. This panel shows how it was read, the order that was drafted, and the reply sent back.</p>
            ) : last.kind === "assistant" ? (
              <div className="space-y-2 text-sm">
                <Step done icon={<Sparkles size={15} />} text="Recognised the owner's number, so the AI business assistant answered instead of the order inbox" />
                {!last.reply && <p className="text-amber-700">The WhatsApp assistant needs the Growth plan.</p>}
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <Step done icon={<MessageCircle size={15} />} text={`Message read by the ${last.parsed.engine === "ai" ? "Claude AI" : "rule"} engine: ${last.parsed.isOrder ? `${last.parsed.lines.length} item line(s)` : "not an order"}`} />
                {last.parsed.lines.length > 0 && (
                  <div className="overflow-x-auto"><table className="w-full rounded-lg border border-slate-200">
                    <thead className="bg-slate-50"><tr><th className="th">Customer wrote</th><th className="th">Matched to</th><th className="th text-right">Qty</th><th className="th text-right">Stock</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {last.parsed.lines.map((l, i) => (
                        <tr key={i}>
                          <td className="td text-xs text-slate-500">“{l.raw}”</td>
                          <td className="td">{l.productName ?? <span className="text-amber-700">No match, needs review</span>}{l.productId && <span className="ml-1 text-xs text-slate-400">{Math.round(l.confidence * 100)}%</span>}</td>
                          <td className="td text-right">{l.qty} {l.unit}</td>
                          <td className={`td text-right ${l.productId && !l.available ? "text-red-600" : ""}`}>{l.stock ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                )}
                {last.order ? (
                  <Step done icon={<CheckCircle2 size={15} />} text={<>Draft order <Link className="font-medium text-emerald-700 hover:underline" to={`/orders/${last.order.id}`}>{last.order.number}</Link> created ({inr(last.order.total)}) and the customer was sent an acknowledgement</>} />
                ) : last.parsed.isOrder ? (
                  <Step icon={<Circle size={15} />} text={<>Some lines need a human check, so the message is waiting in the <Link className="text-emerald-700 hover:underline" to="/inbox">WhatsApp Inbox</Link></>} />
                ) : (
                  <Step icon={<Circle size={15} />} text="Not an order, so it stays in the inbox and no order was created" />
                )}
              </div>
            )}
          </div>
          {orderId && <OrderWalkthrough orderId={orderId} onChange={refreshAll} />}
          <div className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">
            <b>Demo tip:</b> switch “Chatting as” to <i>You, the owner</i> and ask “aaj ki sales kitni hai?”. Owners get business answers on WhatsApp.
            Connect a real WhatsApp Business number in <Link to="/integrations" className="text-emerald-700 hover:underline">Integrations</Link>.
          </div>
        </div>
      </div>
    </div>
  );
}

function Step({ done, icon, text }: { done?: boolean; icon: React.ReactNode; text: React.ReactNode }) {
  return <div className={`flex gap-2 ${done ? "text-slate-800" : "text-slate-500"}`}><span className={done ? "text-emerald-600" : ""}>{icon}</span><span>{text}</span></div>;
}

/** One-click next steps for the order just created, so a demo flows end to end. */
function OrderWalkthrough({ orderId, onChange }: { orderId: string; onChange: () => void }) {
  const o = useQuery({ queryKey: ["order", orderId], queryFn: () => api<Order & { nextStatuses: string[] }>(`/orders/${orderId}`) });
  const run = useMutation({
    mutationFn: async (step: string) => {
      const order = o.data!;
      if (step === "confirm") await post(`/orders/${orderId}/status`, { status: "confirmed", allowShortStock: true });
      if (step === "dispatch") { await post(`/orders/${orderId}/status`, { status: "packed" }); await post(`/orders/${orderId}/status`, { status: "dispatched" }); }
      if (step === "invoice") { const inv = await post<{ id: string }>(`/orders/${orderId}/invoice`); await post(`/invoices/${inv.id}/issue`); }
      if (step === "deliver") await post(`/orders/${orderId}/status`, { status: "delivered" });
      if (step === "pay" && order.invoice) {
        const inv = await api<{ total: number; amountPaid: number }>(`/invoices/${order.invoice.id}`);
        await post(`/invoices/${order.invoice.id}/payments`, { amount: Math.round((inv.total - inv.amountPaid) * 100) / 100, mode: "upi", reference: "DEMO-UPI" });
      }
    },
    onSuccess: () => { o.refetch(); onChange(); },
  });
  if (!o.data) return null;
  const s = o.data.status;
  const inv = o.data.invoice;
  const steps: { key: string; label: string; icon: React.ReactNode; done: boolean; ready: boolean }[] = [
    { key: "confirm", label: "Confirm order (reserves stock)", icon: <CheckCircle2 size={15} />, done: s !== "draft", ready: s === "draft" },
    { key: "dispatch", label: "Pack & dispatch", icon: <Truck size={15} />, done: ["dispatched", "delivered"].includes(s), ready: s === "confirmed" },
    { key: "invoice", label: "Issue GST invoice on WhatsApp", icon: <FileText size={15} />, done: !!inv && inv.status !== "draft", ready: s !== "draft" && s !== "cancelled" && (!inv || inv.status === "draft") },
    { key: "deliver", label: "Mark delivered", icon: <PackageCheck size={15} />, done: s === "delivered", ready: s === "dispatched" },
    { key: "pay", label: "Customer pays by UPI", icon: <IndianRupee size={15} />, done: inv?.status === "paid", ready: !!inv && ["issued", "partially_paid"].includes(inv.status) },
  ];
  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="font-semibold text-slate-900">Walk {o.data.number} through to cash</div>
        <div className="flex gap-2"><Badge value={s} />{inv && <Badge value={inv.status} />}</div>
      </div>
      <div className="space-y-2">
        {steps.map((st) => (
          <div key={st.key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 px-3 py-2">
            <span className={`flex items-center gap-2 text-sm ${st.done ? "text-emerald-700" : "text-slate-700"}`}>{st.done ? <CheckCircle2 size={15} /> : st.icon}{st.label}</span>
            {!st.done && <button className="btn-primary py-1 text-xs" disabled={!st.ready || run.isPending} onClick={() => run.mutate(st.key)}>Do it</button>}
          </div>
        ))}
      </div>
      {run.error && <p className="mt-2 text-sm text-red-600">{(run.error as Error).message}</p>}
      <p className="mt-3 text-xs text-slate-500">Each step sends the customer a WhatsApp update. Watch the phone.</p>
    </div>
  );
}
