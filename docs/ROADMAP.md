# Implementation roadmap and status

Status reflects what is **implemented and verified locally** (embedded PostgreSQL + demo data). Nothing has been deployed to Supabase or Render yet, so anything that depends on those services is marked as implemented but unverified.

Legend: ✅ done & verified · 🟡 partial / implemented but not verified live · ⬜ not started

## Phase 0 — Discovery & architecture ✅
- ✅ Repository inspected (greenfield). Stack chosen per brief: Next.js + TypeScript + Tailwind + Supabase
- ✅ [Architecture](ARCHITECTURE.md), [data model / ER diagrams](DATA_MODEL.md), [workflows](WORKFLOWS.md), [permissions](PERMISSIONS.md), [assumptions](ASSUMPTIONS.md)

## Phase 1 — Platform foundation ✅ (Supabase auth path 🟡)
- ✅ Database migrations (12), constraints, indexes, RLS on every table, column-level grants
- ✅ Roles & permissions (57 codes, 11 configurable roles), Owner guard rails, suspension
- ✅ Company settings (unverified flag), business policies (review flag), configurable lists, lifecycle labels
- ✅ Append-only audit log (row diffs, workflow, approvals, security, document access)
- ✅ App shell: collapsible sidebar, breadcrumbs, command search (Ctrl K), notifications, light / executive dark mode, mobile drawer
- ✅ Design system (validated colour-blind-safe chart palette), skeleton/empty/error states
- ✅ Local demo authentication (bcrypt + signed cookie, guarded by `DEMO_MODE`)
- 🟡 Supabase Auth: sign-in, session refresh, invitation and password-reset flows implemented, not yet run against a live project

## Phase 2 — Core dealership operations ✅
- ✅ Vehicle inventory: records, specs, condition, configurable status lifecycle with history, duplicate chassis/VIN prevention, grid/table, filters, compare, CSV export, QR lookup
- ✅ Vehicle photos and documents: private storage, content-type sniffing, authorised download, access log, uploader attribution (verified with local storage; 🟡 Supabase Storage driver unverified)
- ✅ Customers (duplicate prevention by phone, merge), leads, pipeline board, activities, follow-ups, assignment history
- ✅ Quotations with revisions, tiered discount approval, printable PDF (browser print)
- ✅ Reservations (one live per vehicle), deposits, expiry, cancellation
- ✅ Sales from approved quotations, payments (verify / void with approval), receivables, delivery checklist + receipt

## Phase 3 — Procurement & finance ✅
- ✅ Suppliers & partners directory (verification status), purchase orders with approval, shipments & clearance tracking with delay alerts
- ✅ Vehicle cost ledger (multi-currency, preserved rates, estimates, corrections), landed cost
- ✅ Expenses with threshold approval (auto-posting to vehicle cost), accounts & balances, supplier bills & payables, refunds with approval
- ✅ Shared-cost allocation screen: Procurement › Shared costs and *Share a cost* on each shipment. Split equally or by purchase price, with a live preview. Whole allocations are voided with a reason

## Phase 4 — Management intelligence ✅
- ✅ Executive dashboard (live KPIs, 7 charts, actionable alerts, period filter) + role-based personal dashboard
- ✅ Reporting centre: 15 reports with documented rules and CSV (Excel) export
- ✅ In-app notifications (assignment, approvals, decisions, sales, payments, expiry, follow-ups, overdue)

## Phase 5 — Additional operations 🟡
- ✅ Appointments and test drives (double-booking prevention, test-drive eligibility)
- ✅ Central document repository with expiry tracking and confidentiality
- ✅ Document page with version history: upload a new version, edit details, remove with reason (restores the previous version), per-version access log
- ⬜ After-sales module: deliberately **not activated** until OVI Trading confirms these services
- ⬜ Outbound email (needs a provider) and WhatsApp Business API (needs official setup). Click-to-chat links are available now

## Phase 6 — Public website integration ✅ (website analytics ⬜)
- ✅ Public catalogue API (whitelisted fields, listing statuses per policy), public photos, enquiry → customer + lead + notifications, CORS allow-list, rate limit
- ✅ Built-in public showroom (`/showroom`): filters, vehicle pages with gallery and specifications, call / WhatsApp links, enquiry form. Not indexed by search engines until company details are verified; can be switched off (`PUBLIC_SHOWROOM=false`)
- ⬜ Website analytics

## Phase 7 — Production readiness 🟡
- ✅ Automated tests: 85 database business-rule & security tests, 11 unit tests, HTTP smoke test (5 roles × 63 pages + public showroom), browser end-to-end tests (sales workflow, file handling & document versions, shared-cost allocation, showroom enquiry)
- ✅ Continuous integration (GitHub Actions): lint, tests, production build, typecheck on every push and pull request
- ✅ Lint clean, type-checked, production build passes
- ✅ Shared (database-backed) rate limiting for sign-in and enquiries, safe for several instances
- ✅ Documentation: deployment, security, operations (backup/recovery, admin guide), reporting rules
- ⬜ Deployment to Supabase + Render; backups/PITR configured; error monitoring (Sentry)
- ⬜ External security review / penetration test; load test
- ⬜ Bangla localisation (only a locale setting exists; UI strings are English)
- ⬜ Nonce-based CSP (the current CSP allows inline scripts)

## Suggested next batches
1. Deploy a staging environment (Supabase + Render) and verify the Supabase Auth and Storage paths. This needs the company's Supabase and Render accounts.
2. Management review: company details, policies, roles, quotation terms. Run a pilot with real (non-demo) data.
3. Email notifications once a provider is chosen.
4. Point the company website at the showroom or the catalogue API; add website analytics.
5. Bangla localisation (next-intl) for customer-facing documents first.
