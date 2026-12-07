import "dotenv/config";
import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { ZodError } from "zod";
import { HttpError, requireAuth } from "./lib/auth";
import { PlanError } from "./lib/plans";
import authRoutes from "./routes/auth";
import { cleanupDemoWorkspaces } from "./services/demo";
import billingRoutes from "./routes/billing";
import exportRoutes from "./routes/exports";
import webhookRoutes from "./routes/webhook";
import { customers, products } from "./routes/catalog";
import { invoices, messages, orders } from "./routes/sales";
import { assistant, dashboard, settings } from "./routes/insights";

const app = express();
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.use(helmet());
app.use(cors({ origin: (process.env.CORS_ORIGIN ?? "http://localhost:5190").split(",") }));
// WhatsApp webhooks are verified against the exact raw body, so keep it.
app.use(express.json({ limit: "2mb", verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
app.use(morgan("dev"));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "orderpilot" }));
app.use("/api/auth", authRoutes);
app.use("/api/webhook", webhookRoutes);
app.use("/api/products", requireAuth, products);
app.use("/api/customers", requireAuth, customers);
app.use("/api/messages", requireAuth, messages);
app.use("/api/orders", requireAuth, orders);
app.use("/api/invoices", requireAuth, invoices);
app.use("/api/dashboard", requireAuth, dashboard);
app.use("/api/assistant", requireAuth, assistant);
app.use("/api/settings", requireAuth, settings);
app.use("/api/billing", billingRoutes); // /plans and /webhook are public; the rest require auth
app.use("/api/exports", requireAuth, exportRoutes);

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof PlanError) return res.status(402).json({ error: err.message, code: "upgrade_required", ...err.detail });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
  if (err?.code === "P2002") return res.status(409).json({ error: "Already exists (duplicate SKU or phone number?)" });
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
};
app.use(onError);

const port = Number(process.env.PORT ?? 4200);
app.listen(port, () => console.log(`OrderPilot API on http://localhost:${port}`));

// Hourly removal of expired self-serve demo workspaces.
cleanupDemoWorkspaces().catch((e) => console.error("[demo]", e));
setInterval(() => cleanupDemoWorkspaces().catch((e) => console.error("[demo]", e)), 3_600_000).unref();
