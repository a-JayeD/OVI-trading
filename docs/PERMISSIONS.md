# Permissions & default roles

Generated from the database by `scripts/dev/gen-permissions-doc.mjs` — this is what is actually enforced.
Roles and their permissions are configurable in **Team & roles**; the matrix below is the initial configuration.

**Enforcement:** permission codes are checked by `app.has_perm()` inside RLS policies, workflow functions and column guards.
The interface hides what a user cannot do, but the database refuses it regardless. Only an Owner can grant the Owner role,
the last active Owner cannot be removed, and suspended employees lose all access immediately.

| Abbr. | Role |
|---|---|
| OWN | Owner / Super Administrator — holds every permission |
| GM | General Manager |
| DOC | Document Manager |
| FIN | Finance / Accounts Officer |
| INV | Inventory Manager |
| MKT | Marketing Officer |
| OPS | Operations Manager |
| PRC | Procurement / Import Officer |
| AUD | Read-only Auditor |
| SM | Sales Manager |
| REP | Sales Representative |


### Dashboard

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Executive dashboard** ⚠<br/><sub>`dashboard.executive` — Company-wide financial and performance figures</sub> | ● | ● |  |  |  |  |  |  | ● |  |  |

### Settings

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Manage settings** ⚠<br/><sub>`settings.manage` — Company profile, policies, lookups and workflow configuration</sub> | ● | ● |  |  |  |  |  |  |  |  |  |

### Team

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Manage employees** ⚠<br/><sub>`team.manage` — Invite, edit, suspend employees and assign roles</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Manage roles** ⚠<br/><sub>`team.roles` — Create roles and change role permissions</sub> | ● |  |  |  |  |  |  |  |  |  |  |

### Audit

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View audit history** ⚠<br/><sub>`audit.view` — Read the tamper-evident audit log</sub> | ● | ● |  |  |  |  |  |  | ● |  |  |

### Inventory

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View inventory**<br/><sub>`inventory.view` — View vehicle records, specifications and status history</sub> | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |
| **Add vehicles**<br/><sub>`inventory.create` — Create vehicle records</sub> | ● | ● |  |  | ● |  | ● | ● |  |  |  |
| **Edit vehicles**<br/><sub>`inventory.edit` — Edit vehicle details and condition</sub> | ● | ● |  |  | ● |  | ● | ● |  |  |  |
| **Change vehicle status**<br/><sub>`inventory.change_status` — Move vehicles through the lifecycle</sub> | ● | ● |  |  | ● |  | ● | ● |  |  |  |
| **Archive vehicles**<br/><sub>`inventory.archive` — Archive vehicle records</sub> | ● | ● |  |  | ● |  | ● |  |  |  |  |
| **Set selling prices** ⚠<br/><sub>`inventory.pricing` — Set and change listed selling prices</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Publish to website**<br/><sub>`inventory.publish` — Control which vehicles appear on the public website</sub> | ● | ● |  |  |  | ● | ● |  |  | ● |  |
| **Manage images**<br/><sub>`inventory.images` — Upload and arrange vehicle photographs</sub> | ● | ● |  |  | ● | ● | ● |  |  |  |  |

### Procurement

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View procurement** ⚠<br/><sub>`procurement.view` — Purchase orders, suppliers on vehicles, shipments</sub> | ● | ● |  | ● | ● |  | ● | ● | ● |  |  |
| **Manage procurement** ⚠<br/><sub>`procurement.manage` — Create purchase orders and track shipments</sub> | ● | ● |  |  |  |  | ● | ● |  |  |  |
| **Approve purchase orders** ⚠<br/><sub>`procurement.approve` — Approve or reject purchase orders</sub> | ● | ● |  |  |  |  | ● |  |  |  |  |

### Partners

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View partners**<br/><sub>`partners.view` — Supplier and partner directory</sub> | ● | ● | ● | ● | ● |  | ● | ● | ● |  |  |
| **Manage partners**<br/><sub>`partners.manage` — Create and edit suppliers and partners</sub> | ● | ● |  |  |  |  | ● | ● |  |  |  |

### Costs

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View vehicle costs** ⚠<br/><sub>`costs.view` — Purchase prices, landed costs and cost lines</sub> | ● | ● |  | ● |  |  | ● | ● | ● |  |  |
| **Record vehicle costs** ⚠<br/><sub>`costs.manage` — Record cost lines and allocate shared costs</sub> | ● | ● |  | ● |  |  | ● | ● |  |  |  |
| **Void cost lines** ⚠<br/><sub>`costs.void` — Void incorrect cost lines (with reason)</sub> | ● | ● |  |  |  |  |  |  |  |  |  |

### CRM

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Manage own customers & leads**<br/><sub>`crm.manage` — Create and work customers and leads assigned to them</sub> | ● | ● |  |  |  | ● |  |  |  | ● | ● |
| **View all customers & leads**<br/><sub>`crm.view_all` — See every customer and lead, not only assigned ones</sub> | ● | ● |  |  |  |  |  |  | ● | ● |  |
| **Assign leads**<br/><sub>`crm.assign` — Assign and reassign leads and customers</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Merge customers**<br/><sub>`crm.merge` — Merge duplicate customer records</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |

### Appointments

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Manage appointments**<br/><sub>`appointments.manage` — Schedule and update own appointments</sub> | ● | ● |  |  |  |  | ● |  |  | ● | ● |
| **View all appointments**<br/><sub>`appointments.view_all` — See and schedule appointments for any employee</sub> | ● | ● |  |  | ● |  | ● |  | ● | ● |  |

### Sales

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View all deals**<br/><sub>`sales.view_all` — See all quotations, reservations and sales</sub> | ● | ● |  | ● |  |  |  |  | ● | ● |  |
| **Manage quotations**<br/><sub>`sales.quotations.manage` — Create, submit, revise and send quotations</sub> | ● | ● |  |  |  |  |  |  |  | ● | ● |
| **Approve discounts (limited)** ⚠<br/><sub>`sales.discount.approve` — Approve discounts up to the manager limit</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Approve any discount** ⚠<br/><sub>`sales.discount.approve_any` — Approve discounts above the manager limit</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Manage reservations**<br/><sub>`sales.reservations.manage` — Create and cancel own reservations</sub> | ● | ● |  |  |  |  |  |  |  | ● | ● |
| **Approve reservations**<br/><sub>`sales.reservations.approve` — Approve reservation requests</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Cancel any reservation**<br/><sub>`sales.reservations.cancel_any` — Cancel reservations created by others</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Complete sales**<br/><sub>`sales.complete` — Convert approved quotations into sales</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Record deliveries**<br/><sub>`sales.deliver` — Complete the delivery checklist</sub> | ● | ● |  |  |  |  |  |  |  | ● |  |
| **Deliver with balance** ⚠<br/><sub>`sales.deliver_with_balance` — Deliver despite an outstanding balance (if policy allows)</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Approve sale cancellations** ⚠<br/><sub>`sales.cancel` — Approve cancellation of a recorded sale</sub> | ● | ● |  |  |  |  |  |  |  |  |  |

### Finance

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View finance** ⚠<br/><sub>`finance.view` — Payments, receivables, payables, expenses, accounts</sub> | ● | ● |  | ● |  |  |  |  | ● |  |  |
| **Record payments** ⚠<br/><sub>`finance.payments.record` — Record received and outgoing payments</sub> | ● | ● |  | ● |  |  |  |  |  |  |  |
| **Confirm payments** ⚠<br/><sub>`finance.payments.confirm` — Verify payments as received / paid</sub> | ● | ● |  | ● |  |  |  |  |  |  |  |
| **Approve payment voids** ⚠<br/><sub>`finance.payments.void` — Approve voiding of confirmed payments</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Submit expenses**<br/><sub>`finance.expenses.submit` — Record expenses for approval</sub> | ● | ● |  | ● |  |  | ● | ● |  | ● | ● |
| **Approve expenses** ⚠<br/><sub>`finance.expenses.approve` — Approve or reject expenses</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Request refunds** ⚠<br/><sub>`finance.refunds.request` — Raise refund requests</sub> | ● | ● |  | ● |  |  |  |  |  | ● |  |
| **Approve refunds** ⚠<br/><sub>`finance.refunds.approve` — Approve or reject refunds</sub> | ● | ● |  |  |  |  |  |  |  |  |  |
| **Manage accounts** ⚠<br/><sub>`finance.accounts` — Create and edit cash, bank and MFS accounts</sub> | ● | ● |  | ● |  |  |  |  |  |  |  |
| **Manage supplier bills** ⚠<br/><sub>`finance.bills` — Record and void supplier bills</sub> | ● | ● |  | ● |  |  |  |  |  |  |  |

### Documents

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **View documents**<br/><sub>`documents.view` — Open non-confidential documents</sub> | ● | ● | ● | ● | ● | ● | ● | ● | ● | ● |  |
| **Upload documents**<br/><sub>`documents.upload` — Upload documents to records</sub> | ● | ● | ● | ● | ● |  | ● | ● |  | ● | ● |
| **Confidential documents** ⚠<br/><sub>`documents.confidential` — Access documents marked confidential</sub> | ● | ● | ● |  |  |  |  |  |  |  |  |
| **Manage documents** ⚠<br/><sub>`documents.manage` — Edit, remove and audit document access</sub> | ● | ● | ● |  |  |  | ● |  |  |  |  |

### Reports

| Permission | OWN | GM | DOC | FIN | INV | MKT | OPS | PRC | AUD | SM | REP |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Inventory reports**<br/><sub>`reports.inventory` — Stock, ageing, import progress</sub> | ● | ● |  |  | ● |  | ● | ● | ● | ● |  |
| **Sales reports**<br/><sub>`reports.sales` — Sales, conversion and pipeline reports</sub> | ● | ● |  | ● |  | ● |  |  | ● | ● |  |
| **Finance reports** ⚠<br/><sub>`reports.finance` — Receivables, payables, expenses, cash</sub> | ● | ● |  | ● |  |  |  |  | ● |  |  |
| **Profitability reports** ⚠<br/><sub>`reports.profitability` — Vehicle-level margins and landed cost</sub> | ● | ● |  |  |  |  |  |  | ● |  |  |
| **Team performance** ⚠<br/><sub>`reports.team` — Salesperson performance</sub> | ● | ● |  |  |  |  |  |  | ● | ● |  |

⚠ = sensitive (financial margins, costs, approvals, security). ● = granted.

## Key separations of duty

- Salespeople **propose** discounts; managers approve up to the configured limit; larger discounts need *Approve any discount*.
- Nobody can decide their own approval request (enforced by a database constraint).
- Finance **records** and **confirms** payments; voiding a confirmed payment needs a separate approver (*Approve payment voids*).
- Refunds are requested by one person and approved by another (*Approve refunds*).
- Inventory managers edit vehicles but cannot see purchase prices or margins (*View vehicle costs* is separate).
- Pricing (*Set selling prices*) and website publication (*Publish to website*) are distinct from editing vehicle details.
- The Auditor can read records, reports and the audit log but cannot change anything.
