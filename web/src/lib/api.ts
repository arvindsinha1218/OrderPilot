const TOKEN_KEY = "orderpilot.token";

export const auth = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  set(token: string) { localStorage.setItem(TOKEN_KEY, token); },
  clear() { localStorage.removeItem(TOKEN_KEY); },
};

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (auth.token) headers.set("Authorization", `Bearer ${auth.token}`);
  let body = init.body;
  if (init.json !== undefined) { headers.set("Content-Type", "application/json"); body = JSON.stringify(init.json); }
  const res = await fetch(`/api${path}`, { ...init, headers, body });
  if (res.status === 401 && !path.startsWith("/auth/login")) { auth.clear(); location.href = "/login"; }
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
  if (res.status === 402) notifyUpgrade((data as any)?.error);
  if (!res.ok) throw new Error((data as any)?.error ?? res.statusText);
  return data as T;
}

/** A plan limit or paid feature was hit — Layout listens and shows the upgrade dialog. */
export const UPGRADE_EVENT = "orderpilot:upgrade-required";
export function notifyUpgrade(message?: string) {
  window.dispatchEvent(new CustomEvent(UPGRADE_EVENT, { detail: message ?? "This needs a higher plan." }));
}

/** Downloads a protected file (CSV / Tally XML) with the bearer token. */
export async function download(path: string, fallbackName: string) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${auth.token}` } });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    if (res.status === 402) notifyUpgrade(err.error);
    throw new Error(err.error ?? "Download failed");
  }
  const name = /filename="?([^"]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

export type Plan = { id: "starter" | "growth" | "pro"; name: string; tagline: string; priceMonthly: number; priceYearly: number; ordersPerMonth: number | null; aiQuestionsPerMonth: number; highlights: string[] };
export type Me = {
  user: { id: string; name: string; role: string };
  org: { id: string; name: string; isDemo: boolean; demoExpiresAt: string | null; plan: string; subscriptionStatus: string; currentPeriodEnd: string | null };
};

/** Starts a self-serve demo workspace and stores its token. */
export async function startDemo() {
  const res = await post<{ token: string }>("/auth/demo");
  auth.set(res.token);
}

export const post = <T = any>(path: string, json: unknown = {}) => api<T>(path, { method: "POST", json });
export const put = <T = any>(path: string, json: unknown) => api<T>(path, { method: "PUT", json });

export const inr = (n: number | null | undefined, decimals = false) =>
  `₹${(n ?? 0).toLocaleString("en-IN", decimals ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumFractionDigits: 0 })}`;

export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const fmtTime = (d?: string | null) => (d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
export const phoneFmt = (p: string) => (p.startsWith("91") && p.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : `+${p}`);

// ---- Shared API types ----
export type Product = { id: string; sku: string; name: string; aliases: string; unit: string; price: number; gstRate: number; hsn: string | null; stock: number; lowStockAt: number; active: boolean };
export type Customer = { id: string; name: string; phone: string; gstin: string | null; state: string | null; address: string | null; creditDays: number; creditLimit: number; outstanding?: number; overdue?: number; _count?: { orders: number } };
export type ParsedLine = { raw: string; query: string; qty: number; unit: string; productId: string | null; productName: string | null; sku: string | null; rate: number; gstRate: number; confidence: number; stock: number | null; available: boolean };
export type ParseResult = { engine: "rules" | "ai"; isOrder: boolean; lines: ParsedLine[]; unmatched: number; note?: string };
export type Message = { id: string; body: string; fromPhone: string; fromName: string | null; status: string; createdAt: string; orderId: string | null; parsed: ParseResult | null; customer: { id: string; name: string; phone: string } | null };
export type OrderItem = { id?: string; productId: string | null; description: string; qty: number; unit: string; rate: number; gstRate: number; amount?: number; product?: { stock: number; sku: string } | null };
export type Order = { id: string; number: string; status: string; channel: string; notes: string | null; subtotal: number; taxTotal: number; total: number; createdAt: string; customer: Customer; items: OrderItem[]; invoice: { id: string; number: string | null; status: string } | null; _count?: { items: number } };
export type SalesSummary = {
  period: string; label: string; asOf: string; totalSales: number; orders: number; units: number; aov: number;
  change: { sales: number; orders: number; units: number; aov: number };
  byChannel: { channel: string; amount: number; share: number }[];
  topItems: { name: string; qty: number; amount: number }[];
};
