# OrderPilot — WhatsApp Order-to-Cash

For wholesalers, distributors and retailers who get orders on WhatsApp and retype them into Excel or billing software.

**Flow:** WhatsApp message → order lines matched to the catalog → stock check → draft order → confirm (stock reserved) → GST invoice → payment tracking and reminders, with an AI business assistant on the dashboard and on WhatsApp.

| Feature | What it does |
|---|---|
| WhatsApp inbox | Receives messages through the Meta WhatsApp Cloud API webhook, creates customers automatically and keeps the conversation thread. You can also paste orders that came by phone or SMS. |
| Order reader | Turns "bhai 5 box parle g aur 2 ctn tata salt bhej do" into structured lines. It matches products by name, SKU and **aliases**, converts dozens, and shows a match % and stock for each line. It uses Claude when credentials exist and a built-in rule engine otherwise. |
| Auto-draft | When every line matches, a draft order is created and the customer gets a WhatsApp acknowledgement with the estimated total. |
| Orders | Draft → confirmed → packed → dispatched → delivered. Confirming deducts stock (short stock blocks unless overridden) and cancelling restores it. The customer is notified at each step. |
| GST invoices | CGST+SGST or IGST from the seller and buyer states (state taken from the GSTIN), HSN, round-off, amount in words, `PREFIX/FY/0001` numbering, printable A4 / PDF. Issuing sends the invoice on WhatsApp. |
| Payments | Partial or full payments (UPI, bank, cash, cheque), overpayment blocked, ageing buckets, one-click WhatsApp payment reminders. |
| AI Assistant | "How much sales today?", "Top selling items", "Who owes me money?", "Low stock items", in English or Hinglish. Shows a sales summary card with change vs the previous period and a channel split. Owner numbers (Settings) get the same answers on WhatsApp. |
| Dashboard | Sales today and this month, 14-day chart, pipeline, receivables ageing, top debtors, low stock, channel mix. |
| Live demo | "Try the live demo" on the landing page opens a private sample distributor (6 weeks of orders) in about a second. The **Demo phone** page lets a prospect send WhatsApp orders as a customer or ask the assistant as the owner, then walk the order through to payment. |
| UPI collection | Set a UPI ID in Settings. Invoices then carry a scan-to-pay QR for the balance, and invoice, reminder and payment-receipt messages include it. |
| Integrations | Sales register CSV, HSN summary CSV and Tally Prime XML sales vouchers for any date range. |
| Plans & billing | Starter / Growth / Pro subscriptions with limits on orders and AI questions, a 14-day Growth trial, and Razorpay subscriptions (or a mock gateway locally). |

## Stack

- **backend/**: Node + Express 5 + TypeScript, Prisma (SQLite locally, Postgres/Neon in production), Zod, `@anthropic-ai/sdk`
- **web/**: React 19 + Vite + Tailwind 4 + TanStack Query + Recharts

## Run locally

```powershell
cd backend
copy .env.example .env
npm install
npm run setup      # creates the SQLite DB and loads demo data
npm run dev        # http://localhost:4200
```

```powershell
cd web
npm install
npm run dev        # http://localhost:5190
```

Local seed login: `owner@orderpilot.dev` / `Owner@12345`. Re-running `npm run db:seed` resets that business, so sign in again afterwards. Or click **Try the live demo** on http://localhost:5190.

### Live demo workspaces

The API keeps a small pool of pre-built demo businesses (`DEMO_POOL_SIZE`, default 2) so a prospect gets one instantly. Each visitor gets a private copy that is deleted after 3 days, and each IP can start up to 5 demos an hour. Demo workspaces run on the Pro plan and cannot subscribe.

### Plans and billing

| Plan | Monthly | Orders / month | AI questions / month | Includes |
|---|---|---|---|---|
| Starter | ₹2,499 | 300 | none (rule-based assistant) | Inbox, orders, GST invoices, payments, CSV exports |
| Growth | ₹4,999 | 1,500 | 300 | + AI order reading, AI assistant, owner WhatsApp assistant, Tally export |
| Pro | ₹9,999 | Unlimited | 2,000 | Everything in Growth |

Yearly billing costs 10× the monthly price. New accounts start a 14-day Growth trial. When a trial ends or a payment fails, incoming WhatsApp messages are still saved but new orders are paused (HTTP 402, `upgrade_required`), and the web app opens an upgrade prompt.

`BILLING_GATEWAY=mock` (the default) activates plans instantly. For real billing, set `BILLING_GATEWAY=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` and the `RAZORPAY_PLAN_*` IDs in `backend/.env`, and point a Razorpay webhook at `https://<api-host>/api/billing/webhook`.

Tests (parser, GST maths, assistant intents):

```powershell
cd backend
npm test
```

### AI (optional)

Without credentials everything works on the rule engines. To have Claude read orders and answer assistant questions, sign in once with `ant auth login`, or set `ANTHROPIC_API_KEY` in `backend/.env`. Model: `claude-opus-5-5` at low effort, with structured outputs for order extraction. Set `ORDER_PARSER=rules` to never call the API.

### WhatsApp Cloud API

Without `WHATSAPP_TOKEN` the app runs in **mock mode**: outgoing replies are stored in the conversation and printed to the API console. To connect a real number:

1. In Meta for Developers, create an app with the WhatsApp product and get a **permanent access token** and your **phone number ID**.
2. In `backend/.env`, set `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET` (needed for webhook signature checks) and `WHATSAPP_VERIFY_TOKEN`.
3. In OrderPilot → Settings, enter the phone number ID.
4. In Meta → WhatsApp → Configuration, set the callback URL to `https://<api-host>/api/webhook/whatsapp`, use the same verify token, and subscribe to `messages`.

Free-form replies only reach customers who messaged you in the last 24 hours. Reminders outside that window need an approved **template message** (see roadmap).

## Deploying

Same pattern as the other projects: API on Render, web on Vercel, Postgres on Neon.

1. Change `provider = "sqlite"` to `"postgresql"` in `backend/prisma/schema.prisma` and set `DATABASE_URL` to the Neon pooled URL.
2. Set `JWT_SECRET`, `CORS_ORIGIN=<web url>`, `TRUST_PROXY=1` and the WhatsApp variables on the API host.
3. On the web host, proxy `/api/*` to the API (Vercel rewrite).

## API overview

| Route | Purpose |
|---|---|
| `GET/POST /api/webhook/whatsapp` | Meta verification and inbound messages (signature-checked) |
| `/api/messages` | Inbox, `POST /simulate`, `/:id/reparse`, `/:id/ignore`, `POST /reply` |
| `/api/orders` | CRUD, `PUT /:id/items` (drafts), `POST /:id/status`, `POST /:id/invoice` |
| `/api/invoices` | List and detail, `POST /:id/issue`, `/:id/payments`, `/:id/remind` |
| `/api/products`, `/api/customers` | Masters, `POST /products/:id/adjust` for stock |
| `/api/dashboard`, `/api/assistant/ask`, `/api/settings` | Insights, AI assistant, business settings |
| `POST /api/auth/demo` | Claim a live demo workspace |
| `/api/billing` | `GET /plans` (public), current plan and usage, `POST /subscribe`, `POST /cancel`, `POST /webhook` (Razorpay) |
| `/api/exports` | `invoices.csv`, `hsn.csv`, `tally.xml` (Growth and Pro), each with `?from=&to=` |

## Roadmap (after MVP validation)

- WhatsApp template messages for reminders outside the 24-hour window, plus Razorpay payment links with auto-reconciliation
- Voice notes and photos of handwritten lists (transcription and vision)
- Customer-specific price lists and schemes, credit-limit blocking
- Purchase bills and supplier reorder suggestions from low-stock data
- Two-way Tally sync, Busy and Zoho Books, e-invoice (IRN) and e-way bill
- Multiple users per business with roles
