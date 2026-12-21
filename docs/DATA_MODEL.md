# Data model

The PostgreSQL schema is organised by business domain. Source of truth: `supabase/migrations/*.sql` (each file is commented). Every table has Row Level Security enabled, and sensitive tables are audited.

## Inventory, procurement and costs

```mermaid
erDiagram
  vehicle_brands ||--o{ vehicle_models : has
  vehicle_models ||--o{ vehicles : "model of"
  vehicle_statuses ||--o{ vehicles : "current status"
  vehicles ||--o{ vehicle_status_history : "every transition"
  vehicles ||--o| vehicle_acquisitions : "supplier & sourcing (restricted)"
  vehicles ||--o{ vehicle_costs : "landed-cost ledger (restricted)"
  vehicles ||--o{ vehicle_images : photos
  vehicles ||--o{ documents : files
  partners ||--o{ vehicle_acquisitions : supplies
  partners ||--o{ purchase_orders : "supplier of"
  purchase_orders ||--o{ purchase_order_items : lines
  purchase_order_items |o--|| vehicles : "one vehicle"
  shipments ||--o{ shipment_vehicles : carries
  shipment_vehicles |o--|| vehicles : "one shipment"
  partners ||--o{ supplier_bills : invoices
  supplier_bills ||--o{ payments : "settled by"
  expenses |o--o{ vehicle_costs : "posts (vehicle-related)"
```

- **vehicles**: identity, specifications, condition, status, listing (public flag, listed price). Contains no cost data.
- **vehicle_acquisitions** (1:1) and **vehicle_costs** (1:N) are separated so RLS can hide supplier and cost data from roles that may still see the vehicle.
- **vehicle_costs** is append-only. Each line stores `currency`, `exchange_rate` and a generated `amount_bdt`. Corrections are a void (with reason) plus a new line (`replaces_cost_id`). Lines can be estimates (`is_estimate`), and the landed-cost view separates recorded from estimated amounts.
- Approving a purchase order writes the purchase-price cost line at the **PO's exchange rate**. Approving a vehicle-related expense writes a cost line automatically.
- **Shared costs** (one bill covering several vehicles, e.g. container freight) are split by `app.allocate_shared_cost()` into one line per vehicle with a common `allocation_group_id`, equally or by recorded purchase price. Shares are rounded to the cent and the last vehicle absorbs the difference. `app.void_cost_allocation()` voids a whole group with one reason.
- **documents** keep their version history. A new version references the one it replaces (`previous_version_id`). The database assigns `version`, copies the record links and keeps confidentiality, and marks the replaced row `superseded_at` / `superseded_by_id`. Removing the newest version restores the previous one. Lists show only current versions (`removed_at is null and superseded_at is null`). `uploaded_by` is stamped from the session.

## CRM and appointments

```mermaid
erDiagram
  customers ||--o{ leads : "enquiries"
  customers ||--o{ lead_activities : "communication history"
  leads ||--o{ lead_activities : "calls · notes · follow-ups"
  leads ||--o{ lead_assignments : "assignment history"
  lead_stages ||--o{ leads : stage
  vehicles |o--o{ leads : "vehicle of interest"
  employees ||--o{ leads : "assigned to"
  customers ||--o{ appointments : visits
  employees ||--o{ appointments : "with"
  vehicles |o--o{ appointments : "test drive"
  customers |o--o| customers : "merged into"
```

- Duplicate customers are blocked by a unique index on the normalised phone number (`+880 1712…` = `01712…`). Merging moves leads, activities, appointments and documents. Financial records stay on the original record for traceability.
- Follow-ups are `lead_activities` with `due_at`. `leads.next_follow_up_at` is maintained by a trigger.
- Exclusion constraints prevent double-booking a salesperson, or a test-drive vehicle, in overlapping time ranges.

## Sales, finance and approvals

```mermaid
erDiagram
  quotations ||--o| quotations : "previous revision"
  customers ||--o{ quotations : for
  vehicles ||--o{ quotations : "quoted"
  quotations |o--o{ reservations : "basis of"
  vehicles ||--o{ reservations : "max one live"
  quotations ||--o| sales : "converted to"
  reservations |o--o| sales : "converted to"
  vehicles ||--o{ sales : "max one non-cancelled"
  sales ||--o| deliveries : handover
  reservations ||--o{ payments : deposits
  sales ||--o{ payments : "customer payments"
  refunds ||--o{ payments : "refund payouts"
  expenses ||--o{ payments : "expense payments"
  financial_accounts ||--o{ payments : "cash/bank/MFS"
  approval_requests }o--|| employees : "requested by ≠ decided by"
```

- **quotations**: totals are generated columns. Terms freeze once submitted, and changes create a new revision while the old one is superseded.
- **payments**: one table for all money movements. A `CHECK` requires the right link per type. Amounts are immutable; mistakes are voided (approval needed once confirmed) and re-recorded. Only `confirmed` payments affect balances.
- **approval_requests**: generic (discount, reservation, refund, expense, purchase order, payment void, sale cancellation), with one pending request per record.

## Platform

| Table | Purpose |
|---|---|
| `company_settings`, `business_policies` | Single-row configuration (branding; operating policies) |
| `branches` | Locations |
| `employees`, `roles`, `permissions`, `role_permissions`, `employee_roles` | Configurable RBAC. `roles.is_superuser` = Owner |
| `lookups` | Configurable lists (sources, conditions, cost and expense categories…). Columns reference them through real foreign keys, using a generated constant category column |
| `notifications`, `notification_deliveries` | In-app inbox; outbound delivery log (email/WhatsApp when configured) |
| `audit.audit_logs` | Append-only audit trail |
| `app.number_sequences` | Yearly document numbers (VH-2026-00012, QT-…, SL-…) |
| `app.rate_limit_buckets` | Fixed-window counters for sign-in and public enquiries, shared by all app instances. Server-only (no grants); purged by the daily job |

## Reporting views (security_invoker)

| View | Contents |
|---|---|
| `v_inventory` | Vehicles with labels, stage, days in stock, primary image |
| `v_vehicle_landed_cost` | Recorded / estimated / projected cost per vehicle (requires `costs.view`) |
| `v_vehicle_profitability` | Estimated gross profit per sale (requires `reports.profitability`) |
| `v_customer_receivables` | Outstanding per sale, from confirmed payments |
| `v_supplier_payables` | Outstanding per open supplier bill |
| `v_account_balances` | Opening balance ± confirmed payments per account |

## Migrations

| File | Contents |
|---|---|
| `…0100_foundation` | Settings, policies, RBAC, helpers, numbering, audit, guard rails |
| `…0200_inventory` | Lookups, partners, brands/models, statuses, vehicles, history, images, documents |
| `…0300_crm` | Customers, stages, leads, activities, assignments, appointments |
| `…0400_procurement_costs` | Purchase orders, shipments, supplier bills, vehicle cost ledger |
| `…0500_sales_finance` | Approvals, quotations, reservations, sales, deliveries, accounts, expenses, refunds, payments, notifications |
| `…0600_workflows` | All workflow functions and guards |
| `…0700_reporting_public` | Reporting views, public catalogue and enquiry functions |
| `…0800_security` | RLS policies and column-level grants |
| `…0900_reference_data` | Permissions, roles, lookups, statuses, transitions, stages, initial (unverified) company data |
| `…1000_document_access` | Document download logging |
| `…1100_customer_visibility` | Finance and deal oversight can identify customers |
| `…1200_versions_allocation_platform` | Uploader stamping, document versions, allocation checks and group void, shared rate limiting, public showroom functions (`public_vehicle`, `public_catalogue_facets`, `public_company_profile`) |

Applied migrations are tracked with checksums (`ovi_meta.schema_migrations`). Never edit an applied migration; add a new one.
