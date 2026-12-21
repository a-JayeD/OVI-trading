# OVI DRIVE — System architecture

OVI DRIVE is a **modular monolith**: one Next.js application and one PostgreSQL database, organised by business domain. There are no microservices. Every module shares one data model, so a vehicle's purchase, import, costs, enquiries, reservation, sale, payments and delivery are rows in one connected database rather than records in separate systems.

## Components

```mermaid
flowchart LR
  subgraph Clients
    B[Employee browser<br/>desktop · tablet · mobile]
    W[Public OVI Trading website]
    S[Scheduler<br/>Render Cron Job]
  end
  subgraph App["Next.js 16 application (Render web service)"]
    P[proxy.ts<br/>session refresh]
    RSC[Server Components<br/>pages & reports]
    SA[Server Actions<br/>validated mutations]
    RH[Route handlers<br/>files · exports · public API · cron]
    DAL["Data access layer<br/>withUser / withAnon / withSystem"]
  end
  subgraph Supabase
    AUTH[Supabase Auth<br/>invite-only, optional MFA]
    PG[(PostgreSQL<br/>RLS · constraints · triggers<br/>workflow functions · audit)]
    ST[(Private Storage bucket)]
  end
  B --> P --> RSC & SA
  B --> RH
  W -->|GET /api/public/vehicles<br/>POST /api/public/enquiries| RH
  S -->|Bearer CRON_SECRET| RH
  RSC & SA & RH --> DAL --> PG
  SA & RH --> ST
  P & SA --> AUTH
```

| Layer | Technology | Responsibility |
|---|---|---|
| UI | Next.js App Router, React 19, Tailwind CSS v4, Radix primitives, lucide icons | Server-rendered pages; small client islands for forms, dialogs, charts, search |
| Mutations | Server Actions + zod | Validate input, call the database as the signed-in user, map database errors to readable messages |
| Data access | `postgres` driver (`src/server/db.ts`) | Every query runs in a transaction as the `authenticated` Postgres role with the user's JWT claims |
| Business rules | PostgreSQL | Constraints, triggers, workflow functions, Row Level Security, audit |
| Auth | Supabase Auth (production) | Invite-only accounts, password reset, optional MFA. A local demo mode exists for development only (below) |
| Files | Supabase Storage, private bucket | Vehicle photos and documents; always served through an authorised route handler |
| Hosting | Render (app, cron) + Supabase (database, auth, storage) | See [DEPLOYMENT.md](DEPLOYMENT.md) |

## Defence in depth

Permissions are enforced at four layers. Hiding a button is a convenience, never the control.

1. **Pages and actions** call `requirePermission()` / `requireContext()` (`src/server/context.ts`) and refuse early.
2. **Every query** runs as the Postgres `authenticated` role with `request.jwt.claims.sub` set to the user's id (`withUser`). This is the same mechanism Supabase's Data API uses, so **RLS applies to every query** even if application code has a bug.
3. **RLS policies and column-level grants** (`supabase/migrations/…0800_security.sql`) decide which rows a user can read or change, and which columns can change at all. For example, nobody can `UPDATE vehicles.status` or `payments.amount` directly.
4. **Workflow functions** (`…0600_workflows.sql`) perform multi-step operations atomically. They are `SECURITY DEFINER`, so each one checks permissions explicitly (`app.require_perm`), validates the business state, and writes audit events.

The anonymous website never touches tables. It calls `app.public_catalogue()` and `app.public_submit_enquiry()`, which return or accept a fixed whitelist of fields. The built-in public showroom (`src/app/showroom`) renders the same functions server-side as the `anon` role, so it can show nothing the JSON API cannot.

## Why business rules live in the database

The rules the brief calls non-negotiable are enforced where they cannot be bypassed:

| Rule | Mechanism |
|---|---|
| Unique vehicle identity, no duplicate chassis/VIN | `stock_no` sequence; normalised unique indexes on chassis and VIN |
| One live reservation per vehicle | partial unique index `reservations_one_live_per_vehicle` |
| One sale per vehicle | partial unique index `sales_one_per_vehicle` |
| Sold vehicles never shown as available | status only changes through workflows; `reserved/sold/delivered` are workflow-only |
| Payments linked to a business record | `CHECK` per payment type |
| "Paid" never comes from a status field | balances computed from **confirmed** payments (`app.sale_outstanding`) |
| Historical costs never overwritten | append-only cost ledger; update trigger allows only voiding with a reason |
| No self-approval | `approval_requests` check constraint + `decide_approval` check |
| Financial records never deleted | delete-blocking triggers on payments, sales, refunds, reservations, quotations, expenses, vehicles |
| Tamper-proof audit | append-only `audit.audit_logs` (update/delete/truncate blocked even for the owner) |

## Request lifecycle (example: completing a sale)

```mermaid
sequenceDiagram
  actor M as Sales manager
  participant UI as Quotation page
  participant SA as completeSale (Server Action)
  participant DB as PostgreSQL
  M->>UI: Complete sale
  UI->>SA: FormData (sale date, due date)
  SA->>SA: requireContext() + zod validation
  SA->>DB: BEGIN; SET role authenticated; claims.sub = user
  SA->>DB: select app.complete_sale(quotation, …)
  DB->>DB: require_perm('sales.complete')<br/>quotation approved? discount approved?<br/>vehicle sellable or reserved for this customer?
  DB->>DB: insert sale · reservation→converted · quotation→accepted<br/>vehicle→sold (+history) · lead→won · notify finance · audit rows
  DB-->>SA: sale id (COMMIT)
  SA-->>UI: { ok, redirectTo: /sales/deals/:id }
```

## Code layout

```
supabase/migrations/   Versioned SQL: schema, RLS, workflows, views, reference data
db/local/              Supabase compatibility shim (local/test only — never applied to Supabase)
scripts/               local-db (embedded Postgres), migrate, seed-demo, smoke & e2e checks
src/app/(app)/         Authenticated modules: dashboard, inventory, procurement, partners, crm,
                       appointments, sales, finance, approvals, reports, documents, audit, settings
src/app/api/           files (authorised downloads), export (CSV), public (website API), cron, health
src/app/print/         Printable quotation, delivery receipt, money receipt
src/app/showroom/      Public showroom: published vehicles, vehicle pages, enquiry form (anon role only)
src/server/            env, db, auth, context (permissions), storage, queries, reports registry
src/components/        Design system (ui/), shell, charts, CRM timeline, documents, finance tables
tests/db/              Business-rule & security tests against real Postgres (PGlite)
tests/unit/            Formatting and CSV safety
```

## Local development without Docker

`npm run db:local` starts **PGlite** (PostgreSQL compiled to WebAssembly) behind a Postgres wire-protocol socket, after applying `db/local/supabase-shim.sql` (roles `anon` / `authenticated` / `service_role`, `auth.users`, `auth.uid()`) and every migration. The application, tests and seed script talk to it exactly as they would to Supabase. The test suite (`tests/db`) runs the same migrations in-process, so every RLS policy and trigger is tested against real Postgres semantics.

**Local auth mode** (`AUTH_MODE=local`) verifies bcrypt hashes in `auth.users` and issues an HS256-signed httpOnly cookie. Startup validation refuses it unless `DEMO_MODE=true`, and every page then shows a "Demonstration environment" banner. Production uses Supabase Auth.

## Rendering and caching

Every screen is per-user, permission-filtered and must show live figures, so `cacheComponents` is disabled and pages render dynamically. Mutations call `revalidatePath` so the next render reflects the change. Nothing user-specific is cached on the server.

## Scaling notes

- **One tenant per deployment.** Each dealership gets its own Supabase project, which gives the strongest data isolation. Multi-tenancy (an `organization_id` on every table and policy) can be added later if the product is sold as shared SaaS.
- **Rate limiting** (sign-in, public enquiries) is stored in PostgreSQL (`app.rate_limit_buckets`), so it already works with several instances. Supabase Auth also applies its own limits.
- **Report queries** are plain SQL over indexed tables, adequate for this business's volumes (thousands of vehicles and leads). Materialised views can be added if volumes grow by orders of magnitude.
