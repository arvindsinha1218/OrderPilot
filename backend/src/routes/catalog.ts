// Products (items) and customers (parties).
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/db";
import { HttpError, orgOf } from "../lib/auth";
import { round2 } from "../lib/gst";
import { normalizePhone } from "../lib/util";

export const products = Router();

const ProductBody = z.object({
  sku: z.string().trim().min(1),
  name: z.string().trim().min(1),
  aliases: z.string().default(""),
  unit: z.string().trim().default("pcs"),
  price: z.coerce.number().min(0),
  gstRate: z.coerce.number().refine((n) => [0, 0.25, 3, 5, 12, 18, 28].includes(n), "GST rate must be 0, 0.25, 3, 5, 12, 18 or 28"),
  hsn: z.string().trim().nullish(),
  stock: z.coerce.number().default(0),
  lowStockAt: z.coerce.number().min(0).default(10),
  active: z.boolean().default(true),
});

products.get("/", async (req, res) => {
  const q = String(req.query.q ?? "").trim();
  res.json(
    await prisma.product.findMany({
      where: { orgId: orgOf(req), ...(q ? { OR: [{ name: { contains: q } }, { sku: { contains: q } }, { aliases: { contains: q } }] } : {}) },
      orderBy: { name: "asc" },
    }),
  );
});

products.post("/", async (req, res) => {
  res.status(201).json(await prisma.product.create({ data: { ...ProductBody.parse(req.body), orgId: orgOf(req) } }));
});

products.put("/:id", async (req, res) => {
  const p = await prisma.product.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!p) throw new HttpError(404, "Product not found");
  res.json(await prisma.product.update({ where: { id: p.id }, data: ProductBody.partial().parse(req.body) }));
});

/** Stock adjustment: +received / −damaged etc. */
products.post("/:id/adjust", async (req, res) => {
  const { delta } = z.object({ delta: z.coerce.number(), reason: z.string().optional() }).parse(req.body);
  const p = await prisma.product.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!p) throw new HttpError(404, "Product not found");
  res.json(await prisma.product.update({ where: { id: p.id }, data: { stock: round2(p.stock + delta) } }));
});

export const customers = Router();

const CustomerBody = z.object({
  name: z.string().trim().min(1),
  phone: z.string().trim().min(8).transform(normalizePhone),
  gstin: z.string().trim().toUpperCase().regex(/^\d{2}[A-Z0-9]{13}$/, "GSTIN must be 15 characters").nullish().or(z.literal("").transform(() => null)),
  state: z.string().trim().nullish(),
  address: z.string().trim().nullish(),
  creditDays: z.coerce.number().int().min(0).default(15),
  creditLimit: z.coerce.number().min(0).default(0),
});

customers.get("/", async (req, res) => {
  const orgId = orgOf(req);
  const [list, open] = await Promise.all([
    prisma.customer.findMany({ where: { orgId }, orderBy: { name: "asc" }, include: { _count: { select: { orders: true } } } }),
    prisma.invoice.findMany({ where: { orgId, status: { in: ["issued", "partially_paid"] } }, select: { customerId: true, total: true, amountPaid: true, dueDate: true } }),
  ]);
  const now = new Date();
  res.json(
    list.map((c) => {
      const mine = open.filter((i) => i.customerId === c.id);
      return {
        ...c,
        outstanding: round2(mine.reduce((a, i) => a + i.total - i.amountPaid, 0)),
        overdue: round2(mine.filter((i) => i.dueDate && i.dueDate < now).reduce((a, i) => a + i.total - i.amountPaid, 0)),
      };
    }),
  );
});

customers.post("/", async (req, res) => {
  res.status(201).json(await prisma.customer.create({ data: { ...CustomerBody.parse(req.body), orgId: orgOf(req) } }));
});

customers.put("/:id", async (req, res) => {
  const c = await prisma.customer.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!c) throw new HttpError(404, "Customer not found");
  res.json(await prisma.customer.update({ where: { id: c.id }, data: CustomerBody.partial().parse(req.body) }));
});

customers.get("/:id/messages", async (req, res) => {
  const c = await prisma.customer.findFirst({ where: { id: req.params.id, orgId: orgOf(req) } });
  if (!c) throw new HttpError(404, "Customer not found");
  res.json(await prisma.message.findMany({ where: { customerId: c.id }, orderBy: { createdAt: "asc" }, take: 200 }));
});
