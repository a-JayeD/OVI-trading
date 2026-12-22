# OVI DRIVE — Dealership Intelligence & Management System

*One Platform. Complete Business Control.*

OVI DRIVE is a dealership management platform built for **OVI Trading** (premium automobile importer, Gulshan 2, Dhaka). It connects every part of the business in one database:

**vehicle sourcing → purchase orders → import & clearance → landed cost → inventory → enquiries → quotations → approvals → reservations → sales → payments → delivery → reporting & audit.**

> **Status:** Phases 0–4 and 6 are implemented and verified locally; Phases 5 and 7 are partly done. Still open: after-sales (awaiting confirmation from OVI Trading), outbound email and WhatsApp, and Bangla localisation. See [docs/ROADMAP.md](docs/ROADMAP.md).
> Company details and business policies come from public sources and are flagged in the app until management confirms them ([docs/ASSUMPTIONS.md](docs/ASSUMPTIONS.md)).

## Modules

| Module | Highlights |
|---|---|
| Executive dashboard | Live KPIs, revenue vs expenses, cash flow, funnel, ageing, team performance, actionable alerts. Personal dashboard for other roles |
| Vehicle inventory | Configurable lifecycle with history, duplicate chassis/VIN prevention, photos & documents, compare, CSV export, QR lookup |
| Procurement & imports | Purchase orders with approval, shipments & clearance tracking, multi-currency landed-cost ledger, shared costs (one bill split across vehicles equally or by purchase price) |
| CRM | Customers (duplicate prevention, merge), leads, pipeline board, follow-ups, assignment history, click-to-WhatsApp |
| Sales | Quotations with revisions and tiered discount approval, reservations, sales, delivery checklist, printable documents |
| Finance | Payments (verify / void with approval), receivables, payables, expenses with thresholds, refunds, accounts |
| Appointments | Showroom visits and test drives with double-booking prevention |
| Control | Approvals inbox, 15 reports with documented rules, document repository with version history, tamper-proof audit history |
| Administration | Company branding, business policies, configurable lists, roles & permission matrix, employees |
| Public showroom | `/showroom`: published vehicles with filters, vehicle pages, call / WhatsApp links, enquiry form that creates a lead |
| Website API | Public catalogue (whitelisted fields) and enquiry capture for an existing website |

## Quick start (local demo, no Docker)

Requirements: Node.js 22+.

```bash
npm install
cp .env.example .env.local          # then set LOCAL_AUTH_SECRET to a long random string
npm run db:local -- --reset         # terminal 1 — embedded PostgreSQL on :54329 (keep running)
npm run db:seed:demo                # terminal 2 — synthetic demo data
npm run dev                         # http://localhost:3000
```

Sign in with any demo account shown on the sign-in page (password `Demo@2026!`), e.g. `owner@demo.ovidrive.local`. The public showroom is at http://localhost:3000/showroom (no sign-in). A presentation walkthrough is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md).

If you already have a local database from an earlier version, run `npm run db:migrate` (with `npm run db:local` running) to apply new migrations.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js development, production build, production server |
| `npm run db:local [-- --reset]` | Embedded PostgreSQL with the Supabase compatibility shim + all migrations |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` (Supabase, or Neon with `AUTH_MODE=password`) |
| `npm run build:vercel` | Vercel build: apply migrations (production deployments only), then build |
| `npm run db:seed:demo` | Load synthetic demo data (refuses unless `DEMO_MODE=true`) |
| `npm test` | Database business-rule & security tests + unit tests |
| `npm run test:smoke` | HTTP check of every page for five roles (needs the dev server) |
| `npm run test:e2e` | Browser end-to-end tests: sales workflow, file handling & document versions, shared costs, showroom enquiry (needs the dev server and Playwright Chromium) |
| `npm run typecheck` / `lint` | TypeScript and ESLint |
| `npm run docs:permissions` | Regenerate the permission matrix from the database |

## Deploy to Vercel + Neon

`vercel.json` sets the build command, region (Singapore) and daily job. No Supabase project is needed.

1. Create a Neon database and a Vercel project linked to this repository.
2. In the project, create a **private** Blob store and connect it. Uploads go straight from the browser to it, because Vercel limits request bodies to 4.5 MB.
3. Set these environment variables for Production:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Neon **pooled** connection string (migrations switch to the direct host themselves) |
   | `AUTH_MODE` / `STORAGE_DRIVER` | `password` / `vercel-blob` |
   | `DEMO_MODE` | `false` |
   | `DB_POOL_MAX` / `DB_PREPARE` | `3` / `false` |
   | `AUTH_SECRET`, `CRON_SECRET`, `SETUP_CODE` | Three different random values, e.g. `openssl rand -hex 32` |
   | `APP_URL` | `https://<your domain>` |

4. Deploy to production. The build creates the schema and applies pending migrations.
5. Open `/setup`, enter the `SETUP_CODE` and create the Owner account. The page closes afterwards. Add everyone else under **Settings → Team & roles**.

Preview deployments never run migrations. Give them their own Neon branch if you want to use them.

## Verification (as of this build)

- **99 automated tests pass:** 88 against real PostgreSQL (covering acceptance tests 1–8: acquisition, enquiry, reservation, sale, financial visibility, audit, bypass-proof security, reporting rules, plus document versions, shared-cost allocation, shared rate limiting and the public showroom functions) and 11 unit tests
- **Smoke test:** every page loads for Owner, Sales rep, Finance, Inventory and Auditor. Restricted pages redirect to Forbidden, other people's records are hidden by RLS, the public API exposes no internal fields, and the showroom loads without a session and leaks no chassis numbers
- **Browser end-to-end:** discount and reservation approval → lead creation → deposit verification → sale completion. Photo and document upload, authorised download, access logging and document versions. Shared-cost allocation and void. Showroom enquiry → lead
- `tsc` clean, ESLint clean, `next build` succeeds. GitHub Actions runs lint, tests, build and typecheck on every push and pull request

On a machine with little free memory, the embedded-Postgres tests can fail with `Fatal process out of memory: Zone` while compiling PGlite's WebAssembly. Run them with `node --liftoff-only node_modules/vitest/vitest.mjs run` in that case.

## Documentation

| Document | Contents |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Components, defence in depth, request lifecycle, code layout |
| [DATA_MODEL](docs/DATA_MODEL.md) | ER diagrams, tables, views, migrations |
| [WORKFLOWS](docs/WORKFLOWS.md) | Acquisition, purchase, reservation, finance, follow-up flows and exceptions |
| [PERMISSIONS](docs/PERMISSIONS.md) | Permission catalogue and default role matrix (generated) |
| [SECURITY](docs/SECURITY.md) | Controls, public exposure, production checklist, known limitations |
| [REPORTING](docs/REPORTING.md) | Every dashboard metric and report calculation rule |
| [DEPLOYMENT](docs/DEPLOYMENT.md) | Supabase + Render step by step, environment variables, cron, website API |
| [OPERATIONS](docs/OPERATIONS.md) | Backup & recovery, monitoring, administrator guide |
| [ASSUMPTIONS](docs/ASSUMPTIONS.md) | What still needs management confirmation |
| [ROADMAP](docs/ROADMAP.md) | Phase-by-phase status and next steps |

## Technology

Next.js 16 (App Router, Server Actions) · TypeScript · Tailwind CSS 4 · Radix UI · PostgreSQL (Supabase) with RLS · Supabase Auth & Storage · zod · postgres.js · PGlite for local development and tests · Vitest · Playwright.
