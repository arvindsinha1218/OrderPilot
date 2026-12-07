// GST helpers: state codes, intra/inter-state split, rupee rounding, amount in words.

export const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};

export const STATES = Object.values(STATE_CODES).sort();

/** Resolves a state from a GSTIN (first two digits) or falls back to the stored state name. */
export function resolveState(gstin?: string | null, state?: string | null): string | null {
  const code = gstin?.trim().slice(0, 2);
  if (code && STATE_CODES[code]) return STATE_CODES[code];
  return state?.trim() || null;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type TaxLine = { description: string; hsn?: string | null; qty: number; unit: string; rate: number; gstRate: number };
export type InvoiceLine = TaxLine & { taxable: number; cgst: number; sgst: number; igst: number; total: number };

export function computeTax(lines: TaxLine[], interState: boolean) {
  const out: InvoiceLine[] = lines.map((l) => {
    const taxable = round2(l.qty * l.rate);
    if (interState) {
      const igst = round2((taxable * l.gstRate) / 100);
      return { ...l, taxable, cgst: 0, sgst: 0, igst, total: round2(taxable + igst) };
    }
    // CGST and SGST are each levied at half the rate, so they are always equal.
    const half = round2((taxable * l.gstRate) / 200);
    return { ...l, taxable, cgst: half, sgst: half, igst: 0, total: round2(taxable + 2 * half) };
  });
  const sum = (k: keyof InvoiceLine) => round2(out.reduce((a, l) => a + (l[k] as number), 0));
  const subtotal = sum("taxable");
  const cgst = sum("cgst"), sgst = sum("sgst"), igst = sum("igst");
  const exact = round2(subtotal + cgst + sgst + igst);
  const total = Math.round(exact);
  return { lines: out, subtotal, cgst, sgst, igst, roundOff: round2(total - exact), total };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve",
  "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number) {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
}
function threeDigits(n: number) {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? twoDigits(r) : ""].filter(Boolean).join(" ");
}

/** Indian numbering: 1,23,45,678 → "One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight". */
export function amountInWords(amount: number): string {
  let n = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - n) * 100);
  if (n === 0 && paise === 0) return "Rupees Zero Only";
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (n) parts.push(threeDigits(n));
  let words = `Rupees ${parts.join(" ") || "Zero"}`;
  if (paise) words += ` and ${twoDigits(paise)} Paise`;
  return `${words} Only`;
}
