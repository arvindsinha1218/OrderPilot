export const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Normalises a phone number to WhatsApp's format: digits only, Indian 10-digit numbers get the 91 prefix. */
export function normalizePhone(raw: string) {
  const d = raw.replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? `91${d}` : d;
}

export const startOfDay = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

/** Indian financial year label for a date, e.g. 2026-12-07 → "26-27". */
export function fyLabel(d = new Date()) {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
}
