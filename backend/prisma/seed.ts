/**
 * Demo data for a fictional FMCG distributor. Login (local dev only):
 *   owner@orderpilot.dev / Owner@12345
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/db";
import { createDemoBusiness } from "../src/services/demo";

const DEMO = "Shree Ganesh Traders (Demo)";

async function main() {
  const old = await prisma.organization.findFirst({ where: { name: DEMO, isDemo: false } });
  if (old) await prisma.organization.delete({ where: { id: old.id } }); // cascades
  await prisma.user.deleteMany({ where: { email: "owner@orderpilot.dev" } });
  const { org } = await createDemoBusiness({
    name: DEMO,
    isDemo: false,
    user: { name: "Rakesh Agarwal", email: "owner@orderpilot.dev", passwordHash: await bcrypt.hash("Owner@12345", 10) },
  });
  const counts = await Promise.all([prisma.order.count({ where: { orgId: org.id } }), prisma.invoice.count({ where: { orgId: org.id } })]);
  console.log(`Seeded ${DEMO}: ${counts[0]} orders, ${counts[1]} invoices.`);
  console.log("Login: owner@orderpilot.dev / Owner@12345");
}

main().finally(() => prisma.$disconnect());
