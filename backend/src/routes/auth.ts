import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/db";
import { requireAuth, signToken, type AuthUser } from "../lib/auth";
import { TRIAL_DAYS } from "../lib/plans";
import { addDays } from "../lib/util";
import { claimDemo, DEMO_TTL_DAYS } from "../services/demo";
import crypto from "node:crypto";

const r = Router();

const Register = z.object({
  business: z.string().min(2),
  name: z.string().min(2),
  email: z.email(),
  password: z.string().min(8),
  state: z.string().optional(),
});

r.post("/register", async (req, res) => {
  const b = Register.parse(req.body);
  const email = b.email.toLowerCase();
  if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ error: "An account with this email already exists" });
  const org = await prisma.organization.create({
    data: { name: b.business, state: b.state || "Maharashtra", plan: "growth", subscriptionStatus: "trialing", currentPeriodEnd: addDays(new Date(), TRIAL_DAYS) },
  });
  const user = await prisma.user.create({ data: { orgId: org.id, name: b.name, email, passwordHash: await bcrypt.hash(b.password, 10), role: "ADMIN" } });
  const au: AuthUser = { id: user.id, orgId: org.id, role: "ADMIN", name: user.name };
  res.status(201).json({ token: signToken(au), user: au });
});

r.post("/login", async (req, res) => {
  const b = z.object({ email: z.string(), password: z.string() }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: b.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(b.password, user.passwordHash))) return res.status(401).json({ error: "Wrong email or password" });
  const au: AuthUser = { id: user.id, orgId: user.orgId, role: user.role as AuthUser["role"], name: user.name };
  res.json({ token: signToken(au), user: au });
});

// ---- Self-serve demo: every visitor gets their own pre-filled business (see services/demo.ts). ----
const demoHits = new Map<string, number[]>();

r.post("/demo", async (req, res) => {
  const ip = req.ip ?? "unknown";
  const recent = (demoHits.get(ip) ?? []).filter((t) => t > Date.now() - 3_600_000);
  if (recent.length >= 5) return res.status(429).json({ error: "Too many demo workspaces from this network. Try again in an hour." });
  demoHits.set(ip, [...recent, Date.now()]);

  const id = crypto.randomBytes(6).toString("hex");
  const { org, user } = await claimDemo({
    name: "Demo Owner",
    email: `demo-${id}@demo.orderpilot.local`,
    passwordHash: await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 8), // nobody logs in with it; the token is the key
  });
  const au: AuthUser = { id: user.id, orgId: org.id, role: "ADMIN", name: user.name };
  res.status(201).json({ token: signToken(au), user: au });
});

r.get("/me", requireAuth, async (req, res) => {
  const org = await prisma.organization.findUnique({
    where: { id: req.user!.orgId },
    select: { id: true, name: true, isDemo: true, demoClaimedAt: true, plan: true, subscriptionStatus: true, currentPeriodEnd: true },
  });
  if (!org) return res.status(401).json({ error: "Workspace no longer exists" });
  res.json({ user: req.user, org: { ...org, demoExpiresAt: org.isDemo && org.demoClaimedAt ? addDays(org.demoClaimedAt, DEMO_TTL_DAYS) : null } });
});

export default r;
