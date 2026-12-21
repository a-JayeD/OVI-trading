# Management demonstration script (about 25 minutes)

**Before the meeting:** `npm run db:local -- --reset`, then `npm run db:seed:demo`, then `npm run dev`. All data is synthetic and every screen shows the DEMO banner. Say so at the start: the vehicles are example models from OVI Trading's public advertising, not actual stock. Names and figures are fictional.

Password for every demo account: `Demo@2026!` (accounts are listed on the sign-in page).

| # | Sign in as | Show | Message |
|---|---|---|---|
| 1 | Owner | **Dashboard** in executive dark mode (moon icon): revenue, estimated profit, receivables, alerts, charts. Switch the period | One live view of the business, computed from transactions |
| 2 | Owner | Click an alert (overdue payment) → the sale → payments | Every number drills down to its records |
| 3 | Owner | **Vehicles** → a delivered Alphard → *Costs* tab (JPY purchase at its rate, freight in USD, duty…) → margin card → *History* | Complete vehicle file from purchase to delivery |
| 4 | Owner | **Procurement** → shipments (delayed G 63) → *Share a cost* on a shipment (freight split by purchase price, live preview) → purchase order with approval history | Import tracking connected to inventory and finance; shared bills reach every vehicle's landed cost |
| 5 | Sales rep | **Leads & Pipeline** board → a lead → log a call → schedule follow-up → WhatsApp button | No enquiry is forgotten; mobile-friendly (show on a phone) |
| 6 | Sales rep | Lead → *Quotation* → add a 3% discount → *Submit for approval* | Salespeople propose, managers approve |
| 7 | Sales rep | Open a vehicle (no Costs tab, no margin) → type `/finance` in the address bar → Forbidden | Sensitive data is protected by the database, not just hidden |
| 8 | Sales manager | **Approvals** → approve the discount and the pending reservation; try an 8% discount (exceeds the manager limit) | Configurable approval tiers; no self-approval |
| 9 | Finance | Reservation → *Record deposit* → *Confirm* | A payment counts only once verified |
| 10 | Sales manager | Quotation → *Complete sale* → deal page (balance, delivery blocked until paid) → print quotation | Connected sale: quotation, reservation, lead, vehicle, payments |
| 11 | General manager | **Approvals** → approve the pending detailing expense → open that vehicle's *Costs* tab | Approved expenses flow into vehicle landed cost and profitability |
| 12 | Owner | **Reports** → Vehicle profitability → Export CSV | Documented calculations; exports match the screen |
| 13 | Owner | **Team & roles** → permission matrix (sensitive permissions flagged) | Roles match the organisation and are fully configurable |
| 14 | Owner | **Audit history** → filter by *Vehicles* or *Payments* → before → after values | Accountability: who changed what, when |
| 15 | — | Open `/showroom` on a phone (no sign-in) → a vehicle → send an enquiry → back in the app, the new lead and notification | Public showroom with approved listings only; enquiries become leads instantly. `GET /api/public/vehicles` powers an existing website the same way |

**Close with:** what is configurable (policies, roles, lists, branding). What needs management input (see [ASSUMPTIONS.md](ASSUMPTIONS.md)). Next steps (see [ROADMAP.md](ROADMAP.md)).
