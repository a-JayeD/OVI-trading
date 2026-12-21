# Reporting — calculation rules

Every figure is computed from persisted records at request time. Exports use the **same query** as the on-screen report (`src/server/reports.ts`), so exported totals match the screen. All money is BDT, converted at the exchange rate stored on each transaction. "Today" is the date in Asia/Dhaka.

## Executive dashboard

The period filter (3 / 6 / 12 months, year to date) applies to period figures and monthly charts. Snapshot figures show the current position.

| Metric | Rule | Type |
|---|---|---|
| Sales revenue | Σ `sales.total_amount` (vehicle price − discount + fees), non-cancelled, `sale_date` in period | Period |
| Vehicles sold | Count of those sales | Period |
| Average sale value | Mean `total_amount` of those sales | Period |
| Estimated gross profit | Σ `v_vehicle_profitability.gross_profit` for sales in period (see below). Requires `reports.profitability` | Period, estimate |
| Discounts given | Σ `sales.discount_amount` in period | Period |
| Vehicle purchases | Σ active, non-estimate `purchase_price` cost lines with `incurred_on` in period. Requires `costs.view` | Period |
| Vehicles in stock | Vehicles in a stock or committed stage (Received → Reserved) | Snapshot |
| Available for sale | Vehicles in a sellable status (Ready for Sale), not reserved | Snapshot |
| Reserved | Status Reserved | Snapshot |
| Being imported | Ordered, In Transit, Arrived | Snapshot |
| Clearance / inspection | Customs Clearance, Received, Under Inspection | Snapshot |
| Inventory at cost | Σ projected landed cost (recorded + estimated) of vehicles in stock/committed. Requires `costs.view` | Snapshot |
| Est. selling value | Σ `listed_price` of vehicles in stock/committed (unpriced vehicles excluded and counted) | Snapshot |
| Receivables | Σ outstanding per sale (below) | Snapshot |
| Supplier payables | Σ outstanding per open supplier bill | Snapshot |
| Expenses this month | Σ approved expenses with `expense_date` in the current month | Snapshot |
| Enquiries | Leads created in period | Period |
| Conversion rate | Won leads ÷ leads created in period (cohort). "Won" is set only by a completed sale | Period |

**Charts.** Revenue vs expenses: monthly revenue (sale date) and approved expenses (expense date). Net cash flow: confirmed payments in − confirmed payments out, by payment date, including supplier payments for imports. Lead generation: leads created per month. Funnel: leads created in period whose current stage is at or beyond each stage; lost leads count at the first step only. Inventory ageing: days since a vehicle first entered a stock-stage status. Inventory by brand: vehicles in pipeline and stock.

**Alerts.** Reservations expiring within 48 h; customer payments past due with a balance; supplier bills due within 7 days or overdue; shipments past ETA without arrival; sellable vehicles with no enquiry, quotation or appointment within the configured "attention" days; vehicles in stock without an import/customs document; high-priority new leads (last 3 days, not contacted); missed follow-ups. All are filtered by the viewer's permissions.

## Core definitions

- **Outstanding (customer)** = sale total − confirmed incoming payments on the sale *and its converted reservation* + confirmed refund payouts linked to them. Unverified or void payments never count. (`app.sale_outstanding`)
- **Outstanding (supplier)** = bill amount (BDT at the bill's rate) − confirmed supplier payments (BDT at each payment's rate).
- **Landed cost** — *recorded*: active non-estimate cost lines; *estimated*: active estimate lines; *projected*: recorded + estimated.
- **Estimated gross profit** = vehicle price − approved discount − projected landed cost. Fees are excluded (pass-through). It is marked **provisional** while estimates remain. This is an operational estimate, **not** a statutory accounting figure.
- **Account balance** = opening balance + confirmed inflows − confirmed outflows.

## Report centre

| Report | Permission | Period | Rule |
|---|---|---|---|
| Current inventory | reports.inventory | — | Pipeline/stock/committed vehicles, excluding drafts |
| Vehicle acquisitions | costs.view | ✔ | Purchase date in period; purchase cost from cost lines |
| Import progress | reports.inventory | — | Ordered → Customs Clearance with shipment ETA and delay |
| Landed cost | costs.view | — | Recorded / estimated / projected per open vehicle |
| Inventory ageing | reports.inventory | — | Days since first stock-stage status |
| Vehicle profitability | reports.profitability | ✔ | Gross profit per sale in period |
| Sales performance | reports.sales | ✔ | Sales by date with discounts and outstanding |
| Lead conversion by source | reports.sales | ✔ | Cohort conversion per lead source |
| Salesperson performance | reports.team | ✔ | Leads, wins, overdue follow-ups, units, revenue |
| Customer receivables | reports.finance | — | Outstanding per sale with days overdue |
| Supplier payables | reports.finance | — | Open bills |
| Expenses | reports.finance | ✔ | Approved expenses by category |
| Cash & bank transactions | reports.finance | ✔ | Confirmed payments by account (in/out) |
| Reservations | reports.sales | ✔ | Reservations made, outcome, deposit received |
| Deliveries | reports.sales | ✔ | Handovers with any balance at delivery |

Reports also respect RLS. For example, the profitability view returns no rows to users without `reports.profitability`, even through direct SQL.

## Verifying totals (Acceptance Test 8)

Each report total is a sum over the displayed rows, and the CSV is produced by the same function. To reconcile against the database, run the report's SQL from `src/server/reports.ts` directly (as an authorised user) and compare. The dashboard queries are in `src/server/queries/dashboard.ts`.
