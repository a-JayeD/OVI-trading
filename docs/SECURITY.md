# Security

## Controls implemented

| Requirement | Implementation | Verified by |
|---|---|---|
| Authentication | Supabase Auth in production (`AUTH_MODE=supabase`). Local demo mode only with `DEMO_MODE=true` (startup refuses otherwise) | `src/server/env.ts` validation |
| Invite-only registration | No sign-up page. Employees are created in Team & roles (Supabase invitation email). **Disable public sign-ups in the Supabase dashboard** | Deployment checklist |
| Role-based permissions | 57 permission codes, 11 configurable roles | `tests/db/security.test.ts` |
| Server-side authorisation | `requirePermission()` on pages/actions; every query as `authenticated` with JWT claims | Smoke test (`scripts/smoke.mjs`) |
| PostgreSQL RLS | Enabled on every table; policies per operation; column-level UPDATE grants | `tests/db/*.test.ts` |
| Bypass-proof data security (Test 7) | Direct SQL as a salesperson cannot read costs, suppliers or margins, change status or prices, read audit logs or grant roles | `security.test.ts` |
| Session handling | Supabase SSR cookies refreshed by `src/proxy.ts`. Local mode: HS256 JWT, httpOnly, SameSite=Lax, 8-hour expiry, `Secure` on HTTPS | — |
| Input validation | zod on every Server Action and API route; database CHECK constraints and foreign keys as the second line | — |
| Rate limiting | Sign-in: 5 attempts / 15 min per account, 30 per IP. Public enquiries (API and showroom form): 5 / hour per IP. Counters live in the database (`app.rate_limit_buckets`), so limits hold across instances and restarts; an in-memory window is the fallback if the database is unreachable | `tests/db/platform.test.ts` |
| SQL injection | Parameterised tagged-template queries only; dynamic identifiers whitelisted | Code review |
| XSS | React escaping; no user HTML rendered. CSP in production (`next.config.ts`) | — |
| CSRF | Server Actions check the Origin header (Next.js). Route handlers that mutate are not cookie-authenticated (public enquiry) or need a bearer secret (cron) | — |
| Secure file access | Private bucket. Every download goes through a route that checks RLS first; documents are always sent as attachments; uploads are checked by content signature, not extension | — |
| Confidential documents | `is_confidential` + `documents.confidential` permission enforced in RLS and in the download logger. A new version of a confidential document is always confidential | `tests/db/documents.test.ts` |
| Uploader attribution | `uploaded_by` on documents and photos is stamped from the session by a trigger and cannot be supplied by the client | `documents.test.ts` |
| Download history | `document_access_log` + audit event per download | — |
| Optional MFA | Enable TOTP MFA for privileged accounts in Supabase Auth settings | Deployment checklist |
| Strong password reset | Supabase recovery link → `/auth/set-password` (min 10 chars, mixed case, number). Admin reset is audited | — |
| Secrets | Server-only env vars (no `NEXT_PUBLIC_` prefix). The service-role key is used only on the server, after a permission check (invites, storage). `.env*` is git-ignored | — |
| Audit logging | Append-only `audit.audit_logs`: row changes on sensitive tables (before/after values), workflow events, approvals, sign-in/out/failed attempts, document access | `tests/db/audit.test.ts` |
| Audit immutability | UPDATE/DELETE/TRUNCATE blocked by triggers, even for the table owner; no write grants to users | `audit.test.ts` |
| Soft deletion | Financial and historical records cannot be deleted (triggers); documents and images are soft-removed with reason | `sales-workflow.test.ts` |
| Security headers | `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`; CSP and HSTS in production | — |
| Public website exposure | Only `app.public_catalogue()`, `app.public_vehicle()`, `app.public_catalogue_facets()`, `app.public_company_profile()` (fixed field whitelists) and `app.public_submit_enquiry()`; `anon` has no table privileges. The built-in `/showroom` pages use exactly these functions as `anon` | `security.test.ts`, `platform.test.ts`, smoke test |

## What anonymous visitors can and cannot see

Visible: stock number, title, brand, model, variant, year, body, fuel, transmission, drivetrain, engine, mileage, seats, colours, condition, auction grade, listing status (available / reserved / sold, per policy), price (only if available and not "price on request"), public description, features, public photos.

Also visible: the company's public contact details (name, slogan, address, phone, WhatsApp, email, website, opening hours). The showroom is not offered to search engines until management marks the company details verified.

Never exposed: purchase prices, landed costs, suppliers, chassis/VIN/engine numbers, internal notes, customers, employees, documents, profitability, discount and approval records, quotation terms and internal settings.

## Operational security checklist (production)

- [ ] Supabase Auth: disable sign-ups; enable email confirmations; set Site URL and redirect URL (`https://<app>/auth/confirm`)
- [ ] Enable MFA for Owner, General Manager and Finance accounts
- [ ] Storage: bucket `ovi-private`, **private** (no public access)
- [ ] `AUTH_MODE=supabase`, `DEMO_MODE=false`, no `LOCAL_AUTH_SECRET`
- [ ] Generate a long random `CRON_SECRET`; restrict `PUBLIC_API_ALLOWED_ORIGINS` to the website's origin
- [ ] Database password and service-role key stored only in Render environment settings
- [ ] Supabase Point-in-Time Recovery or daily backups enabled (see [OPERATIONS.md](OPERATIONS.md))
- [ ] Review Supabase Security Advisor after applying migrations
- [ ] Remove demo accounts and data. Never run `db:seed:demo` against production (it refuses unless `DEMO_MODE=true`)

## Known limitations / next steps

- The CSP allows `'unsafe-inline'` scripts (required by the theme pre-paint script and Next.js inline bootstrapping). A nonce-based CSP via `proxy.ts` is a hardening step.
- No automated penetration test has been run yet. Schedule one before go-live.
- Outbound email and WhatsApp are not yet configured (no messages are sent).
