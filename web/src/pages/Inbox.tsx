import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CheckCircle2, EyeOff, MessageSquarePlus, RefreshCw, Send } from "lucide-react";
import { api, fmtTime, phoneFmt, post, type Message, type ParseResult } from "../lib/api";
import ItemsEditor, { type EditItem } from "../components/ItemsEditor";
import { Badge, Empty, ErrorText, Field, Modal, PageHeader, WaText } from "../components/ui";

const FILTERS: [string, string][] = [["open", "To review"], ["converted", "Converted"], ["ignored", "Ignored"], ["", "All"]];

function toItems(p: ParseResult | null): EditItem[] {
  return (p?.lines ?? []).map((l) => ({
    productId: l.productId, description: l.productName ?? l.query, qty: l.qty, unit: l.unit, rate: l.rate, gstRate: l.gstRate,
    hint: l.raw, confidence: l.confidence,
  }));
}

export default function Inbox() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [filter, setFilter] = useState("open");
  const [selId, setSelId] = useState<string | null>(null);
  const [items, setItems] = useState<EditItem[]>([]);
  const [notes, setNotes] = useState("");
  const [simOpen, setSimOpen] = useState(false);
  const [reply, setReply] = useState("");

  const list = useQuery({ queryKey: ["messages", filter], queryFn: () => api<Message[]>(`/messages${filter ? `?status=${filter}` : ""}`), refetchInterval: 15_000 });
  const sel = list.data?.find((m) => m.id === selId) ?? list.data?.[0] ?? null;
  const thread = useQuery({
    queryKey: ["thread", sel?.customer?.id],
    queryFn: () => api<{ id: string; direction: string; body: string; createdAt: string }[]>(`/customers/${sel!.customer!.id}/messages`),
    enabled: !!sel?.customer,
  });

  useEffect(() => { setItems(toItems(sel?.parsed ?? null)); setNotes(sel?.parsed?.note ?? ""); }, [sel?.id, sel?.parsed]);

  const refresh = () => { qc.invalidateQueries({ queryKey: ["messages"] }); qc.invalidateQueries({ queryKey: ["thread"] }); };
  const create = useMutation({
    mutationFn: () => post<{ id: string }>("/orders", {
      customerId: sel!.customer!.id, sourceMessageId: sel!.id, notes: notes || null, channel: "whatsapp",
      items: items.map((i) => ({ productId: i.productId, description: i.description, qty: i.qty, unit: i.unit, rate: i.rate, gstRate: i.gstRate })),
    }),
    onSuccess: (o) => { refresh(); qc.invalidateQueries({ queryKey: ["orders"] }); nav(`/orders/${o.id}`); },
  });
  const reparse = useMutation({ mutationFn: (id: string) => post(`/messages/${id}/reparse`), onSuccess: refresh });
  const ignore = useMutation({ mutationFn: (id: string) => post(`/messages/${id}/ignore`), onSuccess: () => { setSelId(null); refresh(); } });
  const sendReply = useMutation({ mutationFn: () => post("/messages/reply", { customerId: sel!.customer!.id, body: reply }), onSuccess: () => { setReply(""); refresh(); } });

  const unmatched = items.some((i) => !i.productId);

  return (
    <div>
      <PageHeader
        title="WhatsApp Inbox"
        subtitle="Incoming customer messages, read and matched to your catalog. Check the lines, then create the order."
        actions={<button className="btn-ghost" onClick={() => setSimOpen(true)}><MessageSquarePlus size={15} /> Add / simulate message</button>}
      />
      <div className="mb-4 flex gap-1">
        {FILTERS.map(([v, l]) => <button key={v} onClick={() => { setFilter(v); setSelId(null); }} className={`btn ${filter === v ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{l}</button>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <div className="card max-h-[calc(100vh-13rem)] overflow-y-auto">
          {list.data?.length === 0 && <Empty>No messages here.</Empty>}
          <ul className="divide-y divide-slate-100">
            {list.data?.map((m) => (
              <li key={m.id}>
                <button onClick={() => setSelId(m.id)} className={`w-full px-4 py-3 text-left hover:bg-slate-50 ${sel?.id === m.id ? "bg-emerald-50/60" : ""}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-slate-800">{m.customer?.name ?? m.fromName ?? phoneFmt(m.fromPhone)}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">{fmtTime(m.createdAt)}</span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-sm text-slate-500">{m.body}</div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Badge value={m.status} />
                    {m.parsed?.isOrder && <span className="text-xs text-slate-500">{m.parsed.lines.length} items{m.parsed.unmatched ? `, ${m.parsed.unmatched} unmatched` : ""}</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {sel ? (
          <div className="space-y-4">
            <div className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <div>
                  <div className="font-semibold text-slate-900">{sel.customer?.name ?? sel.fromName}</div>
                  <div className="text-xs text-slate-500">{phoneFmt(sel.fromPhone)}</div>
                </div>
                <div className="flex gap-2">
                  <button className="btn-ghost" onClick={() => reparse.mutate(sel.id)} disabled={reparse.isPending}><RefreshCw size={14} className={reparse.isPending ? "animate-spin" : ""} /> Re-read</button>
                  {sel.status !== "converted" && sel.status !== "ignored" && <button className="btn-ghost" onClick={() => ignore.mutate(sel.id)}><EyeOff size={14} /> Not an order</button>}
                </div>
              </div>
              <div className="wa-bg max-h-72 space-y-2 overflow-y-auto p-4">
                {(thread.data ?? [{ id: sel.id, direction: "in", body: sel.body, createdAt: sel.createdAt }]).slice(-12).map((m) => (
                  <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : ""}`}>
                    <div className={`max-w-[80%] rounded-lg px-3 py-1.5 text-slate-800 shadow-sm ${m.direction === "out" ? "bg-[#d9fdd3]" : "bg-white"} ${m.id === sel.id ? "ring-2 ring-emerald-400" : ""}`}>
                      <WaText text={m.body} />
                      <div className="text-right text-[10px] text-slate-400">{fmtTime(m.createdAt)}</div>
                    </div>
                  </div>
                ))}
              </div>
              {sel.customer && (
                <form className="flex gap-2 border-t border-slate-200 p-3" onSubmit={(e) => { e.preventDefault(); if (reply.trim()) sendReply.mutate(); }}>
                  <input className="input" placeholder="Reply on WhatsApp…" value={reply} onChange={(e) => setReply(e.target.value)} />
                  <button className="btn-primary" disabled={!reply.trim() || sendReply.isPending}><Send size={14} /></button>
                </form>
              )}
            </div>

            <div className="card p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Bot size={17} className="text-emerald-600" /> Order lines read from the message
                  {sel.parsed && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-500">{sel.parsed.engine === "ai" ? "Claude AI" : "Rule engine"}</span>}
                </div>
                {sel.orderId && <button className="btn-ghost" onClick={() => nav(`/orders/${sel.orderId}`)}><CheckCircle2 size={14} className="text-emerald-600" /> View order</button>}
              </div>
              {!sel.parsed?.isOrder && items.length === 0 ? (
                <div className="rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                  {(sel.parsed?.note ?? "This doesn't look like an order").replace(/\.?$/, ".")} You can still add lines by hand.
                  <div className="mt-3"><button className="btn-ghost" onClick={() => setItems([{ productId: null, description: "", qty: 1, unit: "pcs", rate: 0, gstRate: 0 }])}>Add lines manually</button></div>
                </div>
              ) : (
                <>
                  <ItemsEditor items={items} onChange={setItems} />
                  <div className="mt-4"><Field label="Notes (delivery instructions etc.)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div>
                  {unmatched && <p className="mt-3 text-sm text-amber-700">Pick a product for each highlighted line, or delete lines that aren't items.</p>}
                  <ErrorText error={create.error} />
                  {sel.status !== "converted" && (
                    <div className="mt-4 flex justify-end">
                      <button className="btn-primary" disabled={!items.length || unmatched || !sel.customer || create.isPending} onClick={() => create.mutate()}>
                        <CheckCircle2 size={15} /> Create draft order
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ) : <div className="card"><Empty>Select a message.</Empty></div>}
      </div>
      <SimulateModal open={simOpen} onClose={() => setSimOpen(false)} onDone={(id) => { setFilter("open"); setSelId(id); refresh(); }} />
    </div>
  );
}

function SimulateModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (id: string | null) => void }) {
  const [f, setF] = useState({ phone: "919812345003", name: "", body: "Bhai 10 box parle g aur 5 box maggi bhejna\n2 bag sugar" });
  const m = useMutation({
    mutationFn: () => post<{ kind: string; message?: { id: string } }>("/messages/simulate", f),
    onSuccess: (r) => { onDone(r.message?.id ?? null); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title="Add a WhatsApp / phone order message">
      <div className="space-y-3">
        <p className="text-sm text-slate-500">Paste an order you received by phone or SMS, or test how messages are read. It goes through the same flow as a real WhatsApp message, including auto-replies.</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Customer phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Name (new customers)"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        </div>
        <Field label="Message"><textarea className="input min-h-28" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <ErrorText error={m.error} />
        <div className="flex justify-end gap-2"><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={m.isPending} onClick={() => m.mutate()}>Process message</button></div>
      </div>
    </Modal>
  );
}
