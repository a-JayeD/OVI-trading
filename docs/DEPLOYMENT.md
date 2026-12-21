# Deployment guide (Supabase + Render)

> Not yet performed against a live environment. The steps below are the intended procedure. Verify each one when deploying.

## 1. Supabase project

1. Create a project (choose the region closest to Dhaka, e.g. Singapore `ap-southeast-1`).
2. **Auth → Providers → Email**: enable email, **disable "Allow new users to sign up"**, keep email confirmation on.
3. **Auth → URL configuration**: Site URL `https://<your-app>`; add redirect URL `https://<your-app>/auth/confirm`.
4. **Auth → Email templates** (Invite, Reset password): change the link to
   `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite` (or `type=recovery`).
5. **Auth → MFA**: enable TOTP; require it for Owner / GM / Finance by policy.
6. **Storage**: create bucket `ovi-private`, **public = off**.
7. **Project settings → API**: copy the Project URL, the `anon` key and the `service_role` key.
8. **Database → Connection string**: use the **Session pooler** (port 5432) URI for the app and for migrations.

## 2. Apply migrations

From your machine (never apply `db/local/supabase-shim.sql` to Supabase):

```bash
DATABASE_URL="postgres://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres" npm run db:migrate
```

Migrations are tracked in `ovi_meta.schema_migrations` with checksums. Re-running applies only new files. Afterwards, review **Advisors → Security** in Supabase.

## 3. First Owner account

1. In Supabase **Auth → Users**, invite the owner's email.
2. In the SQL editor, create the employee and link the auth user:

```sql
insert into public.employees (user_id, employee_code, full_name, email, account_status)
select id, 'EMP-0001', 'Owner Name', email, 'active' from auth.users where email = 'owner@company.com';
insert into public.employee_roles (employee_id, role_id)
select e.id, r.id from public.employees e, public.roles r where e.email = 'owner@company.com' and r.code = 'owner';
```

3. The owner signs in, verifies the company details (Settings → Company), reviews the policies, and invites the team (Team & roles).

## 4. Render web service

`render.yaml` is included (Blueprint). Or configure manually:

| Setting | Value |
|---|---|
| Runtime | Node 22+ |
| Build command | `npm ci && npm run build` |
| Start command | `npm run start` |
| Health check path | `/api/health` |

Environment variables (see `.env.example`):

| Variable | Production value |
|---|---|
| `DATABASE_URL` | Supabase session-pooler URI |
| `DB_POOL_MAX` | `10` (lower than the pooler limit ÷ instances) |
| `DB_PREPARE` | `true` for session pooler / direct; `false` for transaction pooler (6543) |
| `AUTH_MODE` | `supabase` |
| `DEMO_MODE` | `false` |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | From Supabase API settings |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret, server only |
| `STORAGE_DRIVER` / `SUPABASE_STORAGE_BUCKET` | `supabase` / `ovi-private` |
| `CRON_SECRET` | Long random string |
| `APP_URL` | `https://<your-app>` |
| `PUBLIC_API_ALLOWED_ORIGINS` | The public website origin, e.g. `https://www.example.com` |
| `PUBLIC_SHOWROOM` | `true` to serve the built-in showroom at `/showroom`; `false` if the company website uses the API instead |

## 5. Scheduled jobs

Create a **Render Cron Job** (hourly is sensible):

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://<your-app>/api/cron/daily
```

It expires reservations, creates follow-up and overdue-payment notifications, and purges expired rate-limit counters. As a safety net, page loads also expire reservations at most every 10 minutes per instance.

## 6. Public website integration

Two options, which can be used together:

1. **Built-in showroom** at `https://<your-app>/showroom`: published vehicles with filters, vehicle pages with photos and specifications, click-to-call and WhatsApp, and an enquiry form that creates a lead. Link to it from the company website or use it as the website's vehicle section. Search engines are told not to index it until management marks the company details verified (Settings).
2. **JSON API** for an existing website:

   - `GET /api/public/vehicles?brand=&body=&fuel=&minYear=&maxPrice=&q=&limit=&offset=` returns published vehicles with whitelisted fields and `/api/public/images/:id` photo URLs.
   - `POST /api/public/enquiries` takes JSON `{ name, phone, email?, message?, stockNo?, type, preferredDate?, website: "" }` and returns `{ reference }`. It creates or matches the customer by phone, opens a high-priority lead, and notifies the people who assign leads.

Only vehicles marked **Publish on the public website** (and in a received status) appear.

## 7. Go-live checklist

- [ ] Security checklist in [SECURITY.md](SECURITY.md)
- [ ] Company details verified; policies reviewed; quotation terms approved by management
- [ ] Roles reviewed against the real organisation chart
- [ ] Backups / PITR enabled; a restore rehearsed ([OPERATIONS.md](OPERATIONS.md))
- [ ] Error monitoring connected (e.g. Sentry, or Render log streams)
- [ ] Staff trained ([OPERATIONS.md](OPERATIONS.md) — admin guide)
- [ ] Demo data never loaded into production

## Demo deployment (optional)

Local auth mode is intended for laptops and development only. The demo seed (`npm run db:seed:demo`) currently targets the **local** database: it writes demo users directly into `auth.users`. A hosted demo needs a **separate** Supabase project with `DEMO_MODE=true` and `AUTH_MODE=supabase`. The demo users must be created through Supabase Auth (Admin API) and the seed adapted to link them. This is not yet implemented.
