# Assumptions and items needing management confirmation

OVI DRIVE was designed from publicly available information only. Nothing below has been confirmed by OVI Trading. Each item is either a **configurable setting** (with a conservative default) or flagged in the interface until management confirms it.

## Company information (Settings → Company & branding)

Stored as **unverified** (`company_settings.details_verified = false`). Settings shows a warning, and the print preview notes it, until an authorised user ticks "Verified by management".

| Item | Source | Status |
|---|---|---|
| OVI Trading, Plot 1, Road 49, Gulshan 2, Dhaka | Public listings | Needs confirmation |
| +8801799993280 · ovitrading@hotmail.com | Public listings | Needs confirmation |
| Saturday–Thursday 10:00–20:00, Friday afternoon–20:00 | Public listings | Needs confirmation |
| "All Under One Roof" slogan | Public advertising | Needs confirmation |
| Concern of HANIF ENTERPRISE | Some listings | Needs confirmation |
| Branch "Gulshan Showroom" | Inferred from address | Needs confirmation; branches are configurable |

## Partnerships and brands

- The June 2024 **National Finance PLC** MoU is treated as historical. **No financing integration exists**, and no financial institution appears in the system as a verified partner. A partner is shown as "Verified" only after management marks it so, with supporting documents. Financial-institution records show a warning until then.
- Brands seen in public advertising (Toyota, Lexus, BMW, Mercedes-Benz, Land Rover/Range Rover, Bentley) are used **only in demo data**. Nothing suggests authorised-dealer status.

## Business policies (Settings → Business policies)

Flagged "not yet reviewed" until management confirms them. Conservative defaults apply:

| Policy | Default | Rationale |
|---|---|---|
| Discount auto-approval | **0%** (every discount needs approval) | Never approve unauthorised discounts |
| Manager discount limit | **none** (only "Approve any discount" holders may approve) | Escalate by default |
| Reservation requires approval | **Yes** | Vehicle is still held immediately |
| Reservation period | 7 days | Placeholder |
| Minimum booking amount | none | Unknown policy |
| Quotation validity | 7 days | Placeholder |
| Expense auto-approval threshold | **0** (every expense needs approval) | Conservative |
| Payment due after sale | 7 days | Placeholder |
| Delivery with outstanding balance | **Not allowed** | Protects receivables |
| Inventory ageing alert | 90 days | Placeholder |
| "No attention" alert | 14 days | Placeholder |
| Website shows reserved / sold vehicles | Yes / No | Placeholder |

The demo database sets sample values (1% auto, 5% manager limit, BDT 25,000 expense threshold) to demonstrate tiered approvals. They are still flagged as unreviewed.

## Deliberately *not* assumed

- **Tax, VAT, AIT, customs duty and depreciation rates** are not hard-coded or calculated anywhere. Duty and taxes are recorded as actual cost lines, as assessed or paid. Any tax module must be specified by the company's accountant.
- **Statutory accounting:** OVI DRIVE is an operational finance system (payments, receivables, payables, expenses, landed cost, estimated gross profit). It is **not** a general ledger or statutory accounting package.
- **Customs, shipping-line and government integrations:** none. Shipments and clearance are tracked manually.
- **WhatsApp:** only click-to-chat links (`wa.me`). No messages are sent automatically, and no unofficial automation is used. A WhatsApp Business API integration can be added once officially configured. The delivery log (`notification_deliveries`) is ready for it.
- **Email notifications:** in-app notifications are implemented. Outbound email is not yet sent; it requires an email provider to be configured.
- **After-sales services** (warranty, service, complaints): not activated. They should be added as a separate module only if OVI Trading confirms it offers them.
- **Employee structure:** the 11 roles are suggestions. Roles and their permissions are fully editable (Team & roles).

## Technical assumptions

- Single dealership per deployment (one Supabase project per client).
- BDT is the base currency. Foreign-currency rows store the rate used at the time of the transaction.
- Asia/Dhaka (UTC+6, no daylight saving) is the company timezone for "today", due dates and ageing.
- Customer identity documents are stored only when operationally necessary, marked confidential, and restricted to the `documents.confidential` permission.
