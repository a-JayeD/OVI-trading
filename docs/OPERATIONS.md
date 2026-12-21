# Operations: backup & recovery, monitoring, administration

## Backup and recovery

**What must be protected:** the PostgreSQL database (all business records and the audit log) and the private storage bucket (photos, documents).

| Asset | Recommended protection | Notes |
|---|---|---|
| Database | Supabase **Point-in-Time Recovery** (Pro plan add-on) or at least daily backups | PITR allows restoring to a moment before an incident |
| Database (independent copy) | Weekly `pg_dump` to storage outside Supabase | Protects against account-level loss |
| Storage bucket | Periodic sync to a second bucket or provider | Supabase backups do not include Storage objects |
| Configuration | Render env vars documented in a password manager | Never in git |

Independent logical backup (run from a trusted machine or a scheduled job):

```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --file="ovi-$(date +%F).dump"
```

**Restore rehearsal (do this before go-live and quarterly):**

1. Create a scratch Supabase project.
2. `pg_restore --no-owner --dbname="$SCRATCH_URL" ovi-YYYY-MM-DD.dump` (or restore via PITR into a new project).
3. Point a staging deployment at it and sign in. Check the dashboard totals and a recent sale.
4. Record how long it took (recovery time) and how old the backup was (data-loss window).

**Integrity:** the audit log is append-only, and financial records cannot be deleted through the application or by the table owner, so the restored data is trustworthy for investigations.

## Monitoring

- **Health:** `/api/health` (database reachability) is used as the Render health check.
- **Logs:** Render log streams. Unexpected database errors are logged server-side as `Unexpected database error`. Users only see a generic message.
- **Error tracking:** add Sentry (or similar) with `@sentry/nextjs` before go-live. It is not included yet.
- **Database:** Supabase reports (slow queries, connections). Indexes exist for all list and filter paths.
- **Business health:** the dashboard alerts double as operational monitoring (overdue payments, delayed shipments, missed follow-ups).

## Administrator guide

### First-day setup (Owner)

1. **Settings → Company & branding:** correct every detail, adjust quotation terms, tick *Verified by management*.
2. **Settings → Business policies:** set discount limits, reservation rules, expense threshold, alert thresholds, and website display. Tick *Mark as reviewed*.
3. **Settings → Configurable lists:** adjust lead sources, cost and expense categories, payment methods, etc.
4. **Team & roles:** review roles against the organisation, then add employees. Each receives an invitation (Supabase) or a one-time temporary password (demo).
5. **Payments → Account:** create the cash, bank and MFS accounts with opening balances.
6. **Partners:** add suppliers, clearing agents, shipping lines.

### Everyday tasks by role

| Role | Typical flow |
|---|---|
| Sales representative | Leads → log calls / schedule follow-ups → Quotation → Reserve → hand over to manager |
| Sales manager | Approvals (discounts, reservations) → Complete sale → Delivery → team performance report |
| Inventory manager | Add vehicle → upload photos & documents → move through statuses → inspection → Ready for Sale |
| Procurement officer | Purchase order → submit → shipment tracking → record import costs |
| Finance officer | Verify payments (Payments → Awaiting verification) → supplier bills & payments → expenses → receivables follow-up |
| Owner / GM | Dashboard → Approvals → Reports → Audit history |

### Common administrative actions

- **Suspend a leaver:** Team & roles → Edit → Account status *Suspended*. Access ends immediately, and the history is preserved.
- **Reset a password:** Team & roles → key icon. It sends a reset email (Supabase) or issues a one-time temporary password (demo). The action is audited.
- **Correct a mistaken cost:** vehicle → Costs → *Correct* (records a replacement) or *Void* with reason.
- **Correct a mistaken payment:** an unverified payment is voided directly. A confirmed payment needs a void request, approved by someone with *Approve payment voids*.
- **Investigate a change:** Audit history → filter by record, employee or date. Each entry shows before → after values.

## Local demo operations

```bash
npm run db:local -- --reset     # wipe and recreate the local database (applies all migrations)
npm run db:seed:demo            # load synthetic demo data (refuses unless DEMO_MODE=true)
npm run dev                     # http://localhost:3000
```

Demo accounts are listed on the sign-in page (password `Demo@2026!`).
