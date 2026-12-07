// Demo business used by `npm run db:seed` and by the self-serve "Try live demo" button.
// Seeding runs on the Starter plan so it never calls the AI, then switches to the requested plan.
import type { Customer, Product } from "@prisma/client";
import { prisma } from "../lib/db";
import { addDays } from "../lib/util";
import { changeStatus, createInvoiceDraft, createOrder, ingestMessage, issueInvoice, recordPayment } from "./orders";

export const DEMO_OWNER_PHONE = "919820011223";

export const PRODUCTS: [string, string, string, string, number, number, string, number][] = [
  // sku, name, aliases, unit, price, gst, hsn, stock
  ["PG-800", "Parle-G Biscuit 800g", "parle g, parleg, parle, glucose biscuit", "box", 840, 18, "1905", 120],
  ["MAG-70", "Maggi Noodles 70g", "maggi, maggie, noodles", "box", 576, 12, "1902", 90],
  ["TS-1", "Tata Salt 1kg", "tata salt, salt, namak", "carton", 560, 0, "2501", 60],
  ["SUG-50", "Sugar 50kg Bag", "sugar, cheeni, chini, shakkar", "bag", 2150, 5, "1701", 25],
  ["AA-10", "Aashirvaad Atta 10kg", "aashirvaad, ashirwad, atta, aata", "bag", 455, 0, "1101", 80],
  ["FO-1", "Fortune Soyabean Oil 1L", "fortune oil, fortune, soyabean oil, oil", "carton", 1740, 5, "1507", 40],
  ["SE-1", "Surf Excel Easy Wash 1kg", "surf excel, surf, washing powder", "packet", 125, 18, "3402", 200],
  ["VIM-500", "Vim Dishwash Bar 500g", "vim, vim bar, dishwash", "box", 960, 18, "3401", 35],
  ["CL-200", "Colgate Strong Teeth 200g", "colgate, toothpaste, paste", "box", 1300, 18, "3306", 8],
  ["DM-1", "Dairy Milk 23g", "dairy milk, cadbury, chocolate", "box", 900, 18, "1806", 50],
  ["RT-500", "Red Label Tea 500g", "red label, tea, chai, chai patti", "packet", 280, 5, "0902", 150],
  ["BH-150", "Haldiram Bhujia 150g", "haldiram, bhujia, namkeen", "box", 1200, 12, "2106", 6],
  ["LUX-100", "Lux Soap 100g (pack of 4)", "lux, lux soap, soap, sabun", "packet", 160, 18, "3401", 300],
  ["AM-500", "Amul Butter 500g", "amul butter, butter, makkhan", "pcs", 285, 12, "0405", 40],
  ["BIS-1", "Bisleri Water 1L", "bisleri, water, pani, mineral water", "carton", 240, 18, "2201", 70],
];

export const CUSTOMERS: [string, string, string | null, string, number][] = [
  // name, phone, gstin, state, creditDays
  ["Sharma Kirana Store", "919812345001", "27AAAPS1234A1Z5", "Maharashtra", 15],
  ["Patel General Stores", "919812345002", "24AABCP5678B1Z2", "Gujarat", 30],
  ["New Balaji Supermart", "919812345003", "27AADCB9012C1Z9", "Maharashtra", 15],
  ["Gupta Traders", "919812345004", null, "Maharashtra", 7],
  ["Annapurna Provision", "919812345005", "29AAGFA3456D1Z1", "Karnataka", 30],
  ["Sai Krupa Mart", "919812345006", null, "Maharashtra", 15],
];

export async function createDemoBusiness(opts: { name: string; user?: { name: string; email: string; passwordHash: string }; isDemo: boolean; plan?: "starter" | "growth" | "pro" }) {
  const org = await prisma.organization.create({
    data: {
      name: opts.name, gstin: "27AAKFS7788M1ZQ", state: "Maharashtra", address: "Shop 12, APMC Market, Vashi, Navi Mumbai 400703",
      phone: "+91 98200 11223", invoicePrefix: "SGT", autoReply: false, ownerPhones: DEMO_OWNER_PHONE, upiId: "shreeganesh@okhdfcbank",
      plan: "starter", subscriptionStatus: "active", subscriptionId: `mock_demo_${Date.now()}`, currentPeriodEnd: addDays(new Date(), 365),
      isDemo: opts.isDemo,
    },
  });
  const user = opts.user ? await prisma.user.create({ data: { orgId: org.id, ...opts.user } }) : null;

  const products: Product[] = [];
  for (const [sku, name, aliases, unit, price, gstRate, hsn, stock] of PRODUCTS)
    products.push(await prisma.product.create({ data: { orgId: org.id, sku, name, aliases, unit, price, gstRate, hsn, stock: stock + 200, lowStockAt: 10 } }));
  const customers: Customer[] = [];
  for (const [name, phone, gstin, state, creditDays] of CUSTOMERS)
    customers.push(await prisma.customer.create({ data: { orgId: org.id, name, phone, gstin, state, creditDays } }));

  // ~45 days of history.
  let seed = 7;
  const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  const channels = ["whatsapp", "whatsapp", "whatsapp", "phone", "counter", "website"];

  for (let day = 44; day >= 0; day--) {
    const n = day === 0 ? 6 : 1 + Math.floor(rand() * (day < 7 ? 5 : 3));
    for (let k = 0; k < n; k++) {
      const customer = pick(customers);
      const lines = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => ({ productId: pick(products).id, qty: 1 + Math.floor(rand() * 8) }));
      const unique = [...new Map(lines.map((l) => [l.productId, l])).values()];
      const order = await createOrder(org.id, { customerId: customer.id, items: unique, channel: pick(channels) });
      const when = addDays(new Date(), -day);
      when.setHours(9 + Math.floor(rand() * 9), Math.floor(rand() * 60));
      if (when > new Date()) when.setTime(Date.now() - (k + 1) * 600_000); // today's orders can't be in the future
      await prisma.order.update({ where: { id: order.id }, data: { createdAt: when } });
      if (day === 0 && k === 0) continue; // leave a draft for today
      await changeStatus(org.id, order.id, "confirmed", { allowShortStock: true });
      if (day > 1) await changeStatus(org.id, order.id, "packed");
      if (day > 2) await changeStatus(org.id, order.id, "dispatched");
      if (day > 3) await changeStatus(org.id, order.id, "delivered");
      if (day > 2) {
        const draft = await createInvoiceDraft(org.id, order.id);
        const inv = await issueInvoice(org.id, draft.id);
        await prisma.invoice.update({ where: { id: inv.id }, data: { issuedAt: when, dueDate: addDays(when, customer.creditDays) } });
        const r = rand();
        if (day > 10 && r < 0.75) await recordPayment(org.id, inv.id, { amount: inv.total, mode: pick(["upi", "bank", "cash"]), reference: `UTR${Math.floor(rand() * 1e9)}`, paidAt: addDays(when, 5) });
        else if (r < 0.4) await recordPayment(org.id, inv.id, { amount: Math.round(inv.total / 2), mode: "upi", paidAt: addDays(when, 3) });
      }
    }
  }

  // A couple of items running low, so the dashboard has something to flag.
  await prisma.product.updateMany({ where: { orgId: org.id, sku: { in: ["CL-200", "BH-150"] } }, data: { stock: 6 } });

  // Fresh WhatsApp messages waiting in the inbox.
  await prisma.organization.update({ where: { id: org.id }, data: { autoDraft: false } });
  await ingestMessage(org.id, { phone: "919812345003", name: "Balaji Supermart", body: "Bhai 5 box parle g, 3 box maggi aur 2 carton tata salt bhej do kal tak" });
  await ingestMessage(org.id, { phone: "919812345006", name: "Sai Krupa", body: "1. Fortune oil - 4 ctn\n2. Aashirvaad atta 10kg - 10 bag\n3. surf excel 24 pkt\n4. sugar 2 bag" });
  await ingestMessage(org.id, { phone: "919876500077", name: "Om Sai Kirana", body: "Hello sir, need 10 red label tea, 6 colgate box and 2 dozen amul butter. New customer, Thane." });
  await ingestMessage(org.id, { phone: "919812345001", name: "Sharma Kirana", body: "Payment done 12,400 via GPay. Thanks 🙏" });
  await prisma.organization.update({ where: { id: org.id }, data: { autoDraft: true, autoReply: true, plan: opts.plan ?? "pro" } });

  return { org, user };
}

// ---------------- Self-serve demo pool ----------------
// Building a demo business takes seconds (hundreds of writes), so a few spares are kept ready and a
// "Try live demo" click just claims one. Spares are rebuilt every few hours so "today" stays today.

export const DEMO_TTL_DAYS = 3;
const POOL_SIZE = Number(process.env.DEMO_POOL_SIZE ?? 2);
const SPARE_MAX_AGE_MS = 4 * 3_600_000;
let refilling: Promise<void> | null = null;

export function refillDemoPool() {
  refilling ??= (async () => {
    try {
      await prisma.organization.deleteMany({ where: { isDemo: true, demoClaimedAt: null, createdAt: { lt: new Date(Date.now() - SPARE_MAX_AGE_MS) } } });
      while ((await prisma.organization.count({ where: { isDemo: true, demoClaimedAt: null } })) < POOL_SIZE)
        await createDemoBusiness({ name: "Shree Ganesh Traders (Demo)", isDemo: true });
    } catch (e) {
      console.error("[demo] pool refill failed", e);
    } finally {
      refilling = null;
    }
  })();
  return refilling;
}

/** Claims a ready spare (or builds one on the spot if the pool is empty) and adds the visitor as its owner. */
export async function claimDemo(user: { name: string; email: string; passwordHash: string }) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const spare = await prisma.organization.findFirst({ where: { isDemo: true, demoClaimedAt: null }, orderBy: { createdAt: "desc" } });
    const org = spare ?? (await createDemoBusiness({ name: "Shree Ganesh Traders (Demo)", isDemo: true })).org;
    // Conditional update so two simultaneous visitors can't claim the same spare.
    const { count } = await prisma.organization.updateMany({ where: { id: org.id, demoClaimedAt: null }, data: { demoClaimedAt: new Date() } });
    if (!count) continue;
    const created = await prisma.user.create({ data: { orgId: org.id, ...user } });
    void refillDemoPool();
    return { org, user: created };
  }
  throw new Error("Could not allocate a demo workspace");
}

export async function cleanupDemoWorkspaces() {
  const { count } = await prisma.organization.deleteMany({
    where: { isDemo: true, demoClaimedAt: { lt: new Date(Date.now() - DEMO_TTL_DAYS * 86_400_000) } },
  });
  if (count) console.log(`[demo] removed ${count} expired demo workspace(s)`);
  await refillDemoPool();
}
