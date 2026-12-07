import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Boxes, CreditCard, FileText, LogOut, Menu, MessageCircle, X, Package, Plug, Settings, Smartphone, Sparkles, Users } from "lucide-react";
import { api, auth, fmtDate, UPGRADE_EVENT, type Me } from "../lib/api";
import { Modal } from "./ui";

const NAV = [
  { section: "", items: [
    { to: "/", label: "Dashboard", icon: BarChart3, end: true },
    { to: "/assistant", label: "AI Assistant", icon: Sparkles },
    { to: "/demo-phone", label: "Demo phone", icon: Smartphone },
  ] },
  { section: "Order to cash", items: [
    { to: "/inbox", label: "WhatsApp Inbox", icon: MessageCircle, badge: "inbox" },
    { to: "/orders", label: "Orders", icon: Package },
    { to: "/invoices", label: "Invoices & Payments", icon: FileText },
  ] },
  { section: "Masters", items: [
    { to: "/products", label: "Items & Stock", icon: Boxes },
    { to: "/customers", label: "Customers", icon: Users },
  ] },
  { section: "Business", items: [
    { to: "/integrations", label: "Integrations", icon: Plug },
    { to: "/billing", label: "Billing & plan", icon: CreditCard },
    { to: "/settings", label: "Settings", icon: Settings },
  ] },
];

const daysLeft = (d: string | null) => (d ? Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 86_400_000)) : 0);

export default function Layout() {
  const nav = useNavigate();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/auth/me") });
  const inbox = useQuery({ queryKey: ["messages", "open"], queryFn: () => api<unknown[]>("/messages?status=open"), refetchInterval: 15_000 });
  const [upgrade, setUpgrade] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    const on = (e: Event) => setUpgrade((e as CustomEvent<string>).detail);
    window.addEventListener(UPGRADE_EVENT, on);
    return () => window.removeEventListener(UPGRADE_EVENT, on);
  }, []);

  const org = me.data?.org;
  const trialing = org && !org.isDemo && org.subscriptionStatus === "trialing";
  const expired = org && !org.isDemo && ["trialing", "cancelled"].includes(org.subscriptionStatus) && daysLeft(org.currentPeriodEnd) === 0;

  return (
    <div className="min-h-screen lg:flex">
      {/* Mobile top bar */}
      <div className="no-print sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-600 text-white"><MessageCircle size={16} /></div>
          <span className="truncate font-semibold text-slate-900">OrderPilot</span>
        </div>
        <button className="btn-ghost px-2" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={18} /></button>
      </div>
      {menuOpen && <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={() => setMenuOpen(false)} />}
      <aside className={`no-print fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:w-60 lg:shrink-0 lg:translate-x-0 ${menuOpen ? "translate-x-0" : "-translate-x-full"}`}>
        <button className="absolute right-3 top-4 text-slate-400 lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
        <div className="flex items-center gap-2 px-5 py-4">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-600 text-white"><MessageCircle size={18} /></div>
          <div className="min-w-0">
            <div className="font-semibold leading-tight text-slate-900">OrderPilot</div>
            <div className="truncate text-xs text-slate-500">{org?.name ?? "…"}</div>
          </div>
        </div>
        <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-2">
          {NAV.map((g, gi) => (
            <div key={gi}>
              {g.section && <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{g.section}</div>}
              {g.items.map((it) => (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={"end" in it ? it.end : false}
                  className={({ isActive }) => `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${isActive ? "bg-emerald-50 font-medium text-emerald-700" : "text-slate-600 hover:bg-slate-50"}`}
                >
                  <it.icon size={16} />
                  <span className="flex-1">{it.label}</span>
                  {"badge" in it && (inbox.data?.length ?? 0) > 0 && <span className="rounded-full bg-emerald-600 px-1.5 text-xs font-semibold text-white">{inbox.data!.length}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="border-t border-slate-200 p-3">
          <div className="mb-2 px-2 text-sm">
            <div className="font-medium text-slate-800">{me.data?.user.name}</div>
            <div className="text-xs text-slate-500"><span className="capitalize">{org?.plan}</span> plan{org?.isDemo ? " · demo" : ""}</div>
          </div>
          <button className="btn-ghost w-full" onClick={() => { auth.clear(); nav(org?.isDemo ? "/" : "/login"); }}><LogOut size={14} /> {org?.isDemo ? "Exit demo" : "Sign out"}</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1">
        {org?.isDemo && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-900 sm:px-6">
            <span>🎬 <b>Demo workspace</b> with sample data. Try the <Link to="/demo-phone" className="font-medium underline">Demo phone</Link> to send a WhatsApp order. Removed on {fmtDate(org.demoExpiresAt)}.</span>
            <Link to="/signup" onClick={() => auth.clear()} className="btn-primary py-1 text-xs">Start your own free trial</Link>
          </div>
        )}
        {trialing && !expired && (
          <div className="no-print flex items-center justify-between gap-2 bg-emerald-50 px-6 py-2 text-sm text-emerald-900">
            <span>Free trial of the <b className="capitalize">{org.plan}</b> plan: {daysLeft(org.currentPeriodEnd)} day(s) left.</span>
            <Link to="/billing" className="btn-primary py-1 text-xs">Choose a plan</Link>
          </div>
        )}
        {expired && (
          <div className="no-print flex items-center justify-between gap-2 bg-red-50 px-6 py-2 text-sm text-red-800">
            <span>Your {org.subscriptionStatus === "trialing" ? "trial" : "subscription"} has ended. Incoming WhatsApp messages are still saved, but new orders are paused.</span>
            <Link to="/billing" className="btn-primary py-1 text-xs">Choose a plan</Link>
          </div>
        )}
        <div className="p-4 sm:p-6 lg:p-8"><Outlet /></div>
      </main>

      <Modal open={!!upgrade} onClose={() => setUpgrade(null)} title="Upgrade to continue">
        <p className="text-sm text-slate-600">{upgrade}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setUpgrade(null)}>Not now</button>
          <button className="btn-primary" onClick={() => { setUpgrade(null); nav("/billing"); }}>See plans</button>
        </div>
      </Modal>
    </div>
  );
}
