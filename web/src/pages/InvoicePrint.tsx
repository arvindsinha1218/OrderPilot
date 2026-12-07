import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import QRCode from "qrcode";
import { api, fmtDate, inr } from "../lib/api";

type Data = {
  number: string | null; status: string; issuedAt: string | null; dueDate: string | null; createdAt: string; placeOfSupply: string | null; interState: boolean;
  subtotal: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number; amountPaid: number; amountInWords: string;
  lines: { description: string; hsn: string | null; qty: number; unit: string; rate: number; gstRate: number; taxable: number; cgst: number; sgst: number; igst: number; total: number }[];
  org: { name: string; gstin: string | null; address: string | null; phone: string | null; state: string; upiId: string | null };
  customer: { name: string; gstin: string | null; address: string | null; phone: string; state: string | null };
  order: { number: string };
};

/** A4 tax invoice — use the browser's Print → Save as PDF. */
export default function InvoicePrint() {
  const { id } = useParams();
  const { data: d } = useQuery({ queryKey: ["invoice", id], queryFn: () => api<Data>(`/invoices/${id}`) });
  const balance = d ? Math.round((d.total - d.amountPaid) * 100) / 100 : 0;
  const upiLink = d?.org.upiId && d.status !== "draft" && balance > 0
    ? `upi://pay?${new URLSearchParams({ pa: d.org.upiId, pn: d.org.name, am: balance.toFixed(2), cu: "INR", tn: `Invoice ${d.number}` })}`
    : null;
  const [qr, setQr] = useState<string | null>(null);
  useEffect(() => { if (upiLink) QRCode.toDataURL(upiLink, { margin: 1, width: 220 }).then(setQr); else setQr(null); }, [upiLink]);
  if (!d) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  const n = (v: number) => v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-end gap-2">
        <button className="btn-primary" onClick={() => window.print()}>Print / Save PDF</button>
      </div>
      <div className="mx-auto max-w-[210mm] bg-white p-10 text-[13px] text-slate-900 shadow print:shadow-none">
        {d.status === "draft" && <div className="mb-3 rounded bg-amber-50 px-3 py-1 text-center text-xs font-semibold text-amber-700">DRAFT — not a valid tax invoice until issued</div>}
        <div className="flex justify-between border-b-2 border-slate-900 pb-3">
          <div>
            <div className="text-xl font-bold">{d.org.name}</div>
            {d.org.address && <div className="max-w-xs text-slate-600">{d.org.address}</div>}
            <div className="text-slate-600">{d.org.phone}</div>
            {d.org.gstin && <div className="font-medium">GSTIN: {d.org.gstin}</div>}
          </div>
          <div className="text-right">
            <div className="text-lg font-bold">TAX INVOICE</div>
            <div>No: <b>{d.number ?? "—"}</b></div>
            <div>Date: {fmtDate(d.issuedAt ?? d.createdAt)}</div>
            <div>Due: {fmtDate(d.dueDate)}</div>
            <div>Order: {d.order.number}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-b border-slate-300 py-3">
          <div>
            <div className="text-xs font-semibold uppercase text-slate-500">Bill to</div>
            <div className="font-semibold">{d.customer.name}</div>
            {d.customer.address && <div className="text-slate-600">{d.customer.address}</div>}
            <div className="text-slate-600">+{d.customer.phone}</div>
            {d.customer.gstin && <div>GSTIN: {d.customer.gstin}</div>}
          </div>
          <div className="text-right">
            <div className="text-xs font-semibold uppercase text-slate-500">Place of supply</div>
            <div>{d.placeOfSupply ?? "—"}</div>
            <div className="text-slate-600">{d.interState ? "Inter-state (IGST)" : "Intra-state (CGST + SGST)"}</div>
          </div>
        </div>
        <table className="mt-3 w-full border-collapse">
          <thead>
            <tr className="border-y border-slate-400 bg-slate-50 text-left text-xs">
              <th className="p-1.5">#</th><th className="p-1.5">Item</th><th className="p-1.5">HSN</th><th className="p-1.5 text-right">Qty</th><th className="p-1.5 text-right">Rate</th>
              <th className="p-1.5 text-right">Taxable</th><th className="p-1.5 text-right">GST %</th>
              {d.interState ? <th className="p-1.5 text-right">IGST</th> : <><th className="p-1.5 text-right">CGST</th><th className="p-1.5 text-right">SGST</th></>}
              <th className="p-1.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {d.lines.map((l, i) => (
              <tr key={i} className="border-b border-slate-200">
                <td className="p-1.5">{i + 1}</td><td className="p-1.5">{l.description}</td><td className="p-1.5">{l.hsn ?? ""}</td>
                <td className="p-1.5 text-right">{l.qty} {l.unit}</td><td className="p-1.5 text-right">{n(l.rate)}</td><td className="p-1.5 text-right">{n(l.taxable)}</td><td className="p-1.5 text-right">{l.gstRate}</td>
                {d.interState ? <td className="p-1.5 text-right">{n(l.igst)}</td> : <><td className="p-1.5 text-right">{n(l.cgst)}</td><td className="p-1.5 text-right">{n(l.sgst)}</td></>}
                <td className="p-1.5 text-right">{n(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex justify-between gap-6">
          <div className="pt-1"><div className="text-xs font-semibold uppercase text-slate-500">Amount in words</div><div className="font-medium">{d.amountInWords}</div></div>
          <table className="w-64 shrink-0">
            <tbody>
              <tr><td className="py-0.5">Taxable value</td><td className="text-right">{n(d.subtotal)}</td></tr>
              {d.interState ? <tr><td className="py-0.5">IGST</td><td className="text-right">{n(d.igst)}</td></tr> : <><tr><td className="py-0.5">CGST</td><td className="text-right">{n(d.cgst)}</td></tr><tr><td className="py-0.5">SGST</td><td className="text-right">{n(d.sgst)}</td></tr></>}
              {d.roundOff !== 0 && <tr><td className="py-0.5">Round off</td><td className="text-right">{n(d.roundOff)}</td></tr>}
              <tr className="border-t-2 border-slate-900 text-base font-bold"><td className="py-1">Total</td><td className="text-right">{inr(d.total, true)}</td></tr>
              {d.amountPaid > 0 && <tr><td className="py-0.5">Received</td><td className="text-right">{n(d.amountPaid)}</td></tr>}
            </tbody>
          </table>
        </div>
        {qr && (
          <div className="mt-6 flex items-center gap-4 rounded-lg border border-slate-200 p-3">
            <img src={qr} alt="UPI payment QR" className="h-28 w-28" />
            <div>
              <div className="font-semibold">Scan to pay {inr(balance, true)} by UPI</div>
              <div className="text-slate-600">GPay · PhonePe · Paytm · any UPI app</div>
              <div className="mt-1 text-slate-600">UPI ID: <b>{d.org.upiId}</b></div>
            </div>
          </div>
        )}
        <div className="mt-12 flex justify-between text-xs text-slate-500">
          <div>Goods once sold will be taken back only as per our return policy.<br />This is a computer-generated invoice.</div>
          <div className="text-right"><div className="mb-8">For {d.org.name}</div>Authorised signatory</div>
        </div>
      </div>
    </div>
  );
}
