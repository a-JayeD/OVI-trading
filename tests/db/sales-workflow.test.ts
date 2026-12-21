/**
 * Acceptance Test 3 (reservation) and Test 4 (successful sale), end to end:
 * quotation → discount approval → reservation → deposit → sale → payments →
 * delivery, with the separation-of-duties rules enforced in the database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type TestDb } from "../helpers/db";
import { cashAccount, createTeam, customerWithLead, one, readyVehicle, setPolicies, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let vehicleId: string;
let customerId: string;
let leadId: string;
let account: string;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  await setPolicies(db, {
    discount_auto_approve_pct: 1,
    discount_manager_limit_pct: 5,
    reservation_requires_approval: true,
  });
  vehicleId = await readyVehicle(db, team, { price: 20_000_000 });
  ({ customerId, leadId } = await customerWithLead(db, team.rep, "+8801711000001"));
  account = await cashAccount(db);
});
afterAll(() => db.close());

const quotation = (userId: string, discount: number) =>
  db.as(userId, async (q) => {
    const { id } = await one<{ id: string }>(
      q,
      "select app.create_quotation($1, $2, $3, 20000000, $4, $5, null, null, null) as id",
      [customerId, vehicleId, leadId, discount, JSON.stringify([{ label: "Registration assistance", amount: 150000 }])],
    );
    const { status } = await one<{ status: string }>(q, "select app.submit_quotation($1) as status", [id]);
    return { id, status };
  });

const pendingRequest = (entityId: string) =>
  db.sys<{ id: string }>("select id from public.approval_requests where entity_id = $1 and status = 'pending'", [entityId]);

describe("quotations and discount approval", () => {
  it("computes totals from fees and discount", async () => {
    const { id } = await quotation(team.rep, 100_000);
    const q = await db.sys<{ total_amount: string; fees_total: string; discount_pct: string }>(
      "select total_amount, fees_total, discount_pct from public.quotations where id = $1",
      [id],
    );
    expect(Number(q[0].fees_total)).toBe(150_000);
    expect(Number(q[0].total_amount)).toBe(20_050_000);
    expect(Number(q[0].discount_pct)).toBe(0.5);
  });

  it("small discounts within the auto limit are approved immediately", async () => {
    const { status } = await quotation(team.rep, 100_000); // 0.5%
    expect(status).toBe("approved");
  });

  it("a salesperson cannot approve their own discount", async () => {
    const { id, status } = await quotation(team.rep, 600_000); // 3%
    expect(status).toBe("pending_approval");
    const [req] = await pendingRequest(id);
    await rejects(db.as(team.rep, (q) => q("select app.decide_approval($1, true, null)", [req.id])), /own request/);
    await rejects(
      db.as(team.rep2, (q) => q("select app.decide_approval($1, true, null)", [req.id])),
      /sales.discount.approve/,
    );
    await db.as(team.salesManager, (q) => q("select app.decide_approval($1, true, 'ok')", [req.id]));
    const [row] = await db.sys<{ status: string; discount_approved: boolean }>(
      "select status, discount_approved from public.quotations where id = $1",
      [id],
    );
    expect(row).toEqual({ status: "approved", discount_approved: true });
  });

  it("discounts above the manager limit escalate to an authorised approver", async () => {
    const { id } = await quotation(team.rep, 1_600_000); // 8%
    const [req] = await pendingRequest(id);
    await rejects(
      db.as(team.salesManager, (q) => q("select app.decide_approval($1, true, null)", [req.id])),
      /exceeds your approval limit/,
    );
    await db.as(team.gm, (q) => q("select app.decide_approval($1, true, 'Approved by GM')", [req.id]));
  });

  it("terms are frozen after submission; changes require a revision", async () => {
    const { id } = await quotation(team.rep, 0);
    await rejects(
      db.as(team.rep, (q) => q("update public.quotations set discount_amount = 5000 where id = $1", [id])),
      /no longer a draft/,
    );
    const rev = await db.as(team.rep, (q) => one<{ id: string }>(q, "select app.revise_quotation($1) as id", [id]));
    const rows = await db.sys<{ revision: number; status: string }>(
      "select revision, status from public.quotations where id in ($1, $2) order by revision",
      [id, rev.id],
    );
    expect(rows).toEqual([{ revision: 1, status: "superseded" }, { revision: 2, status: "draft" }]);
  });
});

describe("reservation → sale → delivery", () => {
  let reservationId: string;
  let quotationId: string;
  let saleId: string;

  it("reserving makes the vehicle unavailable to everyone else", async () => {
    reservationId = await db.as(team.rep, async (q) =>
      (await one<{ id: string }>(
        q,
        "select app.create_reservation($1, $2, $3, null, null, 500000, true, 'Hold until finance confirmed') as id",
        [vehicleId, customerId, leadId],
      )).id,
    );
    const [r] = await db.sys<{ status: string }>("select status from public.reservations where id = $1", [reservationId]);
    expect(r.status).toBe("pending_approval");
    const [v] = await db.sys<{ status: string }>("select status from public.vehicles where id = $1", [vehicleId]);
    expect(v.status).toBe("reserved");

    const other = await customerWithLead(db, team.rep2, "01811000002");
    await rejects(
      db.as(team.rep2, (q) =>
        q("select app.create_reservation($1, $2, null, null, null, 0, true, null)", [vehicleId, other.customerId]),
      ),
      /cannot be reserved/,
    );
  });

  it("the duplicate-reservation index holds even if the workflow is bypassed", async () => {
    await rejects(
      db.sys(
        `insert into public.reservations (vehicle_id, customer_id, status, expires_at, deposit_refundable)
         values ($1, $2, 'active', now() + interval '1 day', true)`,
        [vehicleId, customerId],
      ),
      /reservations_one_live_per_vehicle/,
    );
  });

  it("a manager approves the reservation and finance records the deposit", async () => {
    const [req] = await pendingRequest(reservationId);
    await db.as(team.salesManager, (q) => q("select app.decide_approval($1, true, null)", [req.id]));
    const payment = await db.as(team.finance, (q) =>
      one<{ id: string; status: string }>(
        q,
        `insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, reservation_id)
         values ('in', 'reservation_deposit', 500000, 'bank_transfer', $1, current_date, $2, $3) returning id, status`,
        [account, customerId, reservationId],
      ),
    );
    expect(payment.status).toBe("pending_verification");
    await db.as(team.finance, (q) => q("select app.confirm_payment($1)", [payment.id]));
  });

  it("a status field alone never marks a payment as confirmed", async () => {
    await rejects(
      db.as(team.finance, (q) =>
        q(`insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id,
             reservation_id, status) values ('in', 'reservation_deposit', 1, 'cash', $1, current_date, $2, $3, 'confirmed')`,
          [account, customerId, reservationId]),
      ),
      /permission denied/,
    );
  });

  it("completing the sale links quotation, reservation, lead and vehicle", async () => {
    quotationId = (await quotation(team.rep, 0)).id;
    await rejects(db.as(team.rep, (q) => q("select app.complete_sale($1, null, null, null)", [quotationId])), /sales.complete/);
    saleId = await db.as(team.salesManager, async (q) =>
      (await one<{ id: string }>(q, "select app.complete_sale($1, null, null, null) as id", [quotationId])).id,
    );
    const [state] = await db.sys<Record<string, string>>(
      `select v.status as vehicle, r.status as reservation, l.stage as lead, q.status as quotation,
              s.reservation_id::text as linked_reservation
       from public.sales s
       join public.vehicles v on v.id = s.vehicle_id
       join public.reservations r on r.id = $2
       join public.leads l on l.id = s.lead_id
       join public.quotations q on q.id = s.quotation_id
       where s.id = $1`,
      [saleId, reservationId],
    );
    expect(state).toEqual({
      vehicle: "sold",
      reservation: "converted",
      lead: "won",
      quotation: "accepted",
      linked_reservation: reservationId,
    });
  });

  it("a sold vehicle cannot be quoted, reserved or sold again", async () => {
    await rejects(quotation(team.salesManager, 0), /already been sold/);
    const other = await customerWithLead(db, team.salesManager, "01811000099");
    await rejects(
      db.as(team.salesManager, (q) =>
        q("select app.create_reservation($1, $2, null, null, null, 0, true, null)", [vehicleId, other.customerId]),
      ),
      /cannot be reserved/,
    );
    // An earlier approved quotation for the same vehicle cannot be converted either.
    const [stale] = await db.sys<{ id: string }>(
      "select id from public.quotations where vehicle_id = $1 and status = 'approved' limit 1",
      [vehicleId],
    );
    await rejects(db.as(team.gm, (q) => q("select app.complete_sale($1, null, null, null)", [stale.id])), /not available/);
  });

  it("outstanding balance is derived from confirmed payments only", async () => {
    const [r] = await db.sys<{ outstanding: string; amount_received: string }>(
      "select outstanding, amount_received from public.v_customer_receivables where sale_id = $1",
      [saleId],
    );
    expect(Number(r.amount_received)).toBe(500_000);
    expect(Number(r.outstanding)).toBe(20_150_000 - 500_000);
  });

  it("over-collection is rejected", async () => {
    await rejects(
      db.as(team.finance, (q) =>
        q(`insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, sale_id)
           values ('in', 'customer_payment', 25000000, 'bank_transfer', $1, current_date, $2, $3)`,
          [account, customerId, saleId]),
      ),
      /exceeds the outstanding balance/,
    );
  });

  it("delivery is blocked until the balance is cleared", async () => {
    const deliver = () =>
      db.as(team.salesManager, (q) =>
        q("select app.record_delivery($1, true, true, 2, 'Floor mats', array['Registration papers'], true, 'Customer', null, null)", [saleId]),
      );
    await rejects(deliver(), /must be cleared before delivery/);

    const pay = await db.as(team.finance, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, sale_id)
         values ('in', 'customer_payment', 19650000, 'pay_order', $1, current_date, $2, $3) returning id`,
        [account, customerId, saleId],
      ),
    );
    await db.as(team.finance, (q) => q("select app.confirm_payment($1)", [pay.id]));
    await deliver();
    const [v] = await db.sys<{ status: string }>("select status from public.vehicles where id = $1", [vehicleId]);
    expect(v.status).toBe("delivered");
  });

  it("payment amounts are immutable and confirmed payments need approval to void", async () => {
    const [p] = await db.sys<{ id: string }>("select id from public.payments where sale_id = $1", [saleId]);
    await rejects(db.sys("update public.payments set amount = 1 where id = $1", [p.id]), /immutable/);
    await rejects(db.sys("delete from public.payments where id = $1", [p.id]), /cannot be deleted/);
    const res = await db.as(team.finance, (q) => one<{ r: string }>(q, "select app.void_payment($1, 'Duplicate entry') as r", [p.id]));
    expect(res.r).toBe("pending_approval");
    const [req] = await pendingRequest(p.id);
    await rejects(db.as(team.finance, (q) => q("select app.decide_approval($1, true, null)", [req.id])), /own request|finance.payments.void/);
    await db.as(team.gm, (q) => q("select app.decide_approval($1, false, 'Payment is genuine')", [req.id]));
  });
});

describe("refunds", () => {
  it("require approval by someone other than the requester", async () => {
    const vehicle2 = await readyVehicle(db, team);
    const { customerId: c2 } = await customerWithLead(db, team.rep, "01911000003");
    const resId = await db.as(team.rep, async (q) =>
      (await one<{ id: string }>(q, "select app.create_reservation($1, $2, null, null, null, 300000, true, null) as id", [vehicle2, c2])).id,
    );
    const pay = await db.as(team.finance, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, reservation_id)
         values ('in', 'reservation_deposit', 300000, 'cash', $1, current_date, $2, $3) returning id`,
        [account, c2, resId],
      ),
    );
    await db.as(team.finance, (q) => q("select app.confirm_payment($1)", [pay.id]));
    await db.as(team.rep, (q) => q("select app.cancel_reservation($1, 'Customer withdrew')", [resId]));

    await rejects(
      db.as(team.rep, (q) => q("select app.request_refund($1, null, 300000, 'Withdrawn')", [resId])),
      /finance.refunds.request/,
    );
    await rejects(
      db.as(team.salesManager, (q) => q("select app.request_refund($1, null, 400000, 'Too much')", [resId])),
      /exceeds confirmed payments/,
    );
    const refundId = await db.as(team.salesManager, async (q) =>
      (await one<{ id: string }>(q, "select app.request_refund($1, null, 300000, 'Customer withdrew') as id", [resId])).id,
    );
    await rejects(
      db.as(team.finance, (q) =>
        q(`insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, refund_id)
           values ('out', 'refund', 300000, 'cash', $1, current_date, $2, $3)`, [account, c2, refundId]),
      ),
      /only be paid after approval/,
    );
    const [req] = await pendingRequest(refundId);
    await rejects(db.as(team.salesManager, (q) => q("select app.decide_approval($1, true, null)", [req.id])), /own request/);
    await db.as(team.gm, (q) => q("select app.decide_approval($1, true, null)", [req.id]));
    const [v] = await db.sys<{ status: string }>("select status from public.vehicles where id = $1", [vehicle2]);
    expect(v.status).toBe("ready_for_sale");
  });
});

describe("reservation expiry", () => {
  it("releases expired reservations back to stock", async () => {
    const vehicle3 = await readyVehicle(db, team);
    const { customerId: c3 } = await customerWithLead(db, team.salesManager, "01511000004");
    const resId = await db.as(team.salesManager, async (q) =>
      (await one<{ id: string }>(q, "select app.create_reservation($1, $2, null, null, now() + interval '1 hour', 0, false, null) as id", [vehicle3, c3])).id,
    );
    await db.sys("update public.reservations set reserved_at = now() - interval '3 hours', expires_at = now() - interval '1 minute' where id = $1", [resId]);
    const [{ n }] = await db.sys<{ n: number }>("select app.expire_reservations() as n");
    expect(n).toBe(1);
    const [v] = await db.sys<{ status: string }>("select status from public.vehicles where id = $1", [vehicle3]);
    expect(v.status).toBe("ready_for_sale");
  });
});
