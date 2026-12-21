# Business workflows

Each workflow step is a database function or a guarded update, so it is atomic, permission-checked and audited, whichever screen triggers it.

## A — New vehicle acquisition

```mermaid
flowchart LR
  A[Vehicle record<br/>Draft / Sourcing] --> B[Purchase order<br/>draft]
  B --> C{Submit for<br/>approval}
  C -->|approver ≠ requester| D[PO approved]
  C -->|rejected with reason| B
  D --> E[Purchase-price cost line<br/>at PO exchange rate<br/>+ acquisition record]
  D --> F[Supplier bill → payments]
  D --> G[Ordered → In Transit → Arrived<br/>→ Customs Clearance]
  G --> H[Received → Under Inspection]
  H --> I[Ready for Sale]
  G -.-> J[Shipment & clearance tracking<br/>delay alerts]
  H -.-> K[Import, repair, transport costs<br/>→ landed cost]
```

- Allowed status moves are configured in `vehicle_status_transitions`. Every move records who, when and remarks.
- Only received vehicles can be published to the website.

## B — Customer purchase

```mermaid
flowchart LR
  L[Lead<br/>website · walk-in · social] --> Q[Qualify · showroom visit<br/>test drive]
  Q --> QT[Quotation draft]
  QT --> S{Discount within<br/>auto limit?}
  S -->|yes| AP[Approved]
  S -->|no| DA[Discount approval<br/>manager ≤ limit, else senior]
  DA --> AP
  AP --> SENT[Sent to customer]
  SENT --> R[Reservation + deposit]
  R --> SALE[Sale<br/>vehicle → Sold · lead → Won]
  SALE --> PAY[Payments confirmed<br/>balance → 0]
  PAY --> DEL[Delivery checklist<br/>vehicle → Delivered]
```

- A sale can only be created from an approved quotation whose discount is approved.
- The vehicle must be Ready for Sale, or reserved **for the same customer**.
- Delivery is blocked while a balance is outstanding, unless policy allows it and the user holds `sales.deliver_with_balance` and gives a reason.

## C — Reservation

```mermaid
stateDiagram-v2
  [*] --> pending_approval: created by user without approve permission
  [*] --> active: created by an approver / approval not required
  pending_approval --> active: approved
  pending_approval --> rejected: rejected (vehicle released)
  active --> converted: sale completed
  active --> cancelled: cancelled with reason (vehicle released)
  active --> expired: past expiry (vehicle released automatically)
  pending_approval --> expired
```

The vehicle is held (status Reserved) from creation, so no other customer can reserve or buy it. Refunds of deposits are a separate, approved request.

## D — Financial transaction

```mermaid
flowchart LR
  T[Payment recorded<br/>linked to sale / reservation /<br/>bill / expense / refund] --> V[Pending verification]
  V -->|finance confirms| C[Confirmed<br/>affects balances]
  V -->|rejected| X[Void with reason]
  C -->|void request| AR{Approval by<br/>authorised manager}
  AR -->|approved| X
  AR -->|rejected| C
```

- Over-collection is rejected: customer payments cannot exceed the outstanding balance, counting unverified payments too.
- Refunds can only be paid after approval, and cannot exceed confirmed money received.
- Expenses above the configured threshold need approval. Approved vehicle-related expenses post to the vehicle's landed cost.

## E — Customer follow-up

```mermaid
flowchart LR
  N[Lead created] --> AS[Assigned<br/>notification to owner]
  AS --> F[Follow-up scheduled<br/>due date & next action]
  F --> RM[Reminder<br/>dashboard · daily job]
  RM --> LOG[Interaction logged<br/>call · WhatsApp · visit]
  LOG --> NX{Next action}
  NX --> F
  NX --> W[Won via sale]
  NX --> LO[Lost with reason]
```

Reassignment needs `crm.assign` and is recorded in `lead_assignments`.

## Exceptions, corrections and overrides

| Situation | How it is handled |
|---|---|
| Wrong cost amount | Void (reason, `costs.void`) + correction line |
| One bill covers several vehicles | Procurement › Shared costs (or *Share a cost* on a shipment): split equally or by purchase price into a line per vehicle (`costs.manage`). A wrong allocation is voided as a whole with a reason (`costs.void`) and re-entered |
| Corrected or renewed document | Open the document › *Upload new version*. The old file stays in the version history; removing a wrong new version brings the previous one back |
| Wrong payment | Unverified: void directly. Confirmed: void request → approval |
| Customer withdraws | Cancel reservation (reason) → refund request → approval → refund payment |
| Sale must be reversed | Sale-cancellation request → approval → vehicle back to stock; refunds handled separately |
| Quotation terms change | New revision; old revision superseded, history kept |
| Duplicate customer | Authorised merge (`crm.merge`), audited |
| Expired reservation | Released automatically by `app.expire_reservations()` (cron + safety net on page load) |
| Delivery with balance | Only if the policy allows it, plus a dedicated permission and a recorded reason |
