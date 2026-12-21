/**
 * Procurement → landed cost → profitability, expenses and the append-only
 * cost ledger (Business Rules 7, 8; Acceptance Tests 1, 5, 8).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type TestDb } from "../helpers/db";
import { brandModel, createTeam, one, setPolicies, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let supplierId: string;
let vehicleA: string;
let vehicleB: string;
let poId: string;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  await setPolicies(db, { expense_approval_threshold: 50000 });
  const { brandId, modelId } = await brandModel(db, "Toyota", "Land Cruiser");
  supplierId = await db.as(team.procurement, async (q) =>
    (await one<{ id: string }>(
      q,
      `insert into public.partners (name, partner_types, country) values ('Sample Export Co.', '{vehicle_supplier}', 'Japan') returning id`,
    )).id,
  );
  [vehicleA, vehicleB] = await db.as(team.procurement, async (q) => {
    const ids: string[] = [];
    for (const chassis of ["LC300-1", "LC300-2"]) {
      ids.push((await one<{ id: string }>(
        q,
        `insert into public.vehicles (brand_id, model_id, model_year, chassis_no, status) values ($1, $2, 2024, $3, 'ordered') returning id`,
        [brandId, modelId, chassis],
      )).id);
    }
    return ids;
  });
});
afterAll(() => db.close());

describe("purchase orders", () => {
  it("draft → submit → approval by someone else creates purchase cost lines at the PO exchange rate", async () => {
    poId = await db.as(team.procurement, async (q) => {
      const po = await one<{ id: string }>(
        q,
        `insert into public.purchase_orders (supplier_id, currency, exchange_rate, payment_terms)
         values ($1, 'JPY', 0.8125, '30% advance, balance before shipment') returning id`,
        [supplierId],
      );
      await q("insert into public.purchase_order_items (purchase_order_id, vehicle_id, unit_price) values ($1, $2, 14000000), ($1, $3, 16000000)", [po.id, vehicleA, vehicleB]);
      await q("select app.submit_purchase_order($1)", [po.id]);
      return po.id;
    });
    const [req] = await db.sys<{ id: string }>("select id from public.approval_requests where entity_id = $1", [poId]);
    await rejects(db.as(team.procurement, (q) => q("select app.decide_approval($1, true, null)", [req.id])), /own request/);
    await db.as(team.gm, (q) => q("select app.decide_approval($1, true, null)", [req.id]));

    const costs = await db.as(team.finance, (q) =>
      q<{ amount_bdt: string; currency: string; exchange_rate: string }>(
        "select amount_bdt, currency, exchange_rate from public.vehicle_costs where vehicle_id = $1",
        [vehicleA],
      ),
    );
    expect(costs).toEqual([{ amount_bdt: "11375000.00", currency: "JPY", exchange_rate: "0.812500" }]);
    const [acq] = await db.sys<{ supplier_id: string }>("select supplier_id from public.vehicle_acquisitions where vehicle_id = $1", [vehicleA]);
    expect(acq.supplier_id).toBe(supplierId);
  });

  it("vehicles on a submitted PO cannot be changed", async () => {
    await rejects(
      db.as(team.procurement, (q) => q("update public.purchase_order_items set unit_price = 1 where purchase_order_id = $1", [poId])),
      /only be changed while the purchase order is a draft/,
    );
  });

  it("approval status cannot be set by direct update", async () => {
    await rejects(
      db.as(team.procurement, (q) => q("update public.purchase_orders set status = 'received' where id = $1", [poId])),
      /cannot move from approved to received/,
    );
    await db.as(team.procurement, (q) => q("update public.purchase_orders set status = 'ordered' where id = $1", [poId]));
  });
});

describe("vehicle cost ledger", () => {
  it("allocates a shared freight cost by purchase price, to the cent", async () => {
    await db.as(team.procurement, (q) =>
      q("select app.allocate_shared_cost($1::uuid[], 'by_purchase_price', 'shipping', 'Container freight', null, 'USD', 122.5, 3000, current_date, false)", [
        [vehicleA, vehicleB],
      ]),
    );
    const rows = await db.sys<{ amount: string }>(
      "select amount from public.vehicle_costs where category = 'shipping' order by vehicle_id = $1 desc",
      [vehicleA],
    );
    const total = rows.reduce((s, r) => s + Number(r.amount), 0);
    expect(total).toBe(3000);
    expect(Number(rows[0].amount)).toBe(1400); // 14M / 30M of 3000
  });

  it("cost lines are immutable; corrections are void + new line", async () => {
    const line = await db.as(team.procurement, (q) =>
      one<{ id: string }>(
        q,
        "insert into public.vehicle_costs (vehicle_id, category, amount, description) values ($1, 'transport', 45000, 'Port to showroom') returning id",
        [vehicleA],
      ),
    );
    await rejects(db.as(team.procurement, (q) => q("update public.vehicle_costs set amount = 1 where id = $1", [line.id])), /permission denied/);
    await rejects(db.sys("update public.vehicle_costs set amount = 1 where id = $1", [line.id]), /immutable/);
    await rejects(db.as(team.procurement, (q) => q("select app.void_vehicle_cost($1, 'typo')", [line.id])), /costs.void/);
    await db.as(team.gm, (q) => q("select app.void_vehicle_cost($1, 'Wrong amount — replaced')", [line.id]));
    await db.as(team.procurement, (q) =>
      q("insert into public.vehicle_costs (vehicle_id, category, amount, source_type, replaces_cost_id) values ($1, 'transport', 40000, 'correction', $2)", [vehicleA, line.id]),
    );
    const [lc] = await db.as(team.gm, (q) =>
      q<{ recorded_cost: string }>("select recorded_cost from public.v_vehicle_landed_cost where vehicle_id = $1", [vehicleA]),
    );
    // 11,375,000 purchase + 1,400×122.5 freight + 40,000 transport
    expect(Number(lc.recorded_cost)).toBe(11_375_000 + 171_500 + 40_000);
  });

  it("an allocation is voided as a whole, by someone allowed to void costs", async () => {
    const [{ group }] = await db.as(team.procurement, (q) =>
      q<{ group: string }>("select app.allocate_shared_cost($1::uuid[], 'equal', 'transport', 'Port to showroom convoy', null, 'BDT', 1, 90001, current_date, false) as group", [
        [vehicleA, vehicleB],
      ]),
    );
    const lines = await db.sys<{ amount: string }>("select amount from public.vehicle_costs where allocation_group_id = $1 order by amount", [group]);
    expect(lines.map((l) => Number(l.amount))).toEqual([45000.5, 45000.5]);

    await rejects(db.as(team.procurement, (q) => q("select app.void_cost_allocation($1, 'Duplicate entry')", [group])), /costs.void/);
    await rejects(db.as(team.gm, (q) => q("select app.void_cost_allocation($1, '  ')", [group])), /reason is required/);
    const voided = await db.as(team.gm, (q) =>
      one<{ n: number }>(q, "select app.void_cost_allocation($1, 'Duplicate entry') as n", [group]),
    );
    expect(voided.n).toBe(2);
    const after = await db.sys<{ status: string; void_reason: string }>("select status, void_reason from public.vehicle_costs where allocation_group_id = $1", [group]);
    expect(after.every((l) => l.status === "void" && l.void_reason === "Duplicate entry")).toBe(true);
    await rejects(db.as(team.gm, (q) => q("select app.void_cost_allocation($1, 'again')", [group])), /not found or already void/);
  });

  it("rejects allocations that list a vehicle twice or have no positive amount", async () => {
    await rejects(
      db.as(team.procurement, (q) =>
        q("select app.allocate_shared_cost($1::uuid[], 'equal', 'transport', 'x', null, 'BDT', 1, 1000, current_date, false)", [[vehicleA, vehicleA]]),
      ),
      /can only be selected once/,
    );
    await rejects(
      db.as(team.procurement, (q) =>
        q("select app.allocate_shared_cost($1::uuid[], 'equal', 'transport', 'x', null, 'BDT', 1, -50, current_date, false)", [[vehicleA, vehicleB]]),
      ),
      /greater than zero/,
    );
  });
});

describe("expenses", () => {
  it("small expenses auto-approve; larger ones wait for approval and then post to the vehicle", async () => {
    const small = await db.as(team.rep, (q) =>
      one<{ status: string }>(q, "insert into public.expenses (category, description, amount, expense_date) values ('office', 'Printer paper', 2500, current_date) returning status"),
    );
    expect(small.status).toBe("approved");

    const big = await db.as(team.procurement, (q) =>
      one<{ id: string; status: string }>(
        q,
        `insert into public.expenses (category, description, amount, expense_date, vehicle_id, cost_category)
         values ('vehicle_cost', 'Customs duty LC300-1', 6500000, current_date, $1, 'customs_duty') returning id, status`,
        [vehicleA],
      ),
    );
    expect(big.status).toBe("pending_approval");
    expect(await db.sys("select 1 from public.vehicle_costs where source_id = $1", [big.id])).toHaveLength(0);
    const [req] = await db.sys<{ id: string }>("select id from public.approval_requests where entity_id = $1", [big.id]);
    await db.as(team.gm, (q) => q("select app.decide_approval($1, true, null)", [req.id]));
    expect(await db.sys("select 1 from public.vehicle_costs where source_id = $1 and category = 'customs_duty'", [big.id])).toHaveLength(1);
  });

  it("salespeople cannot set an expense to approved themselves", async () => {
    await rejects(
      db.as(team.rep, (q) =>
        q("insert into public.expenses (category, description, amount, expense_date, status) values ('office', 'Lunch', 90000, current_date, 'approved')"),
      ),
      /permission denied/,
    );
  });
});

describe("supplier payables", () => {
  it("tracks bills and payments against them", async () => {
    const bill = await db.as(team.finance, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.supplier_bills (supplier_id, purchase_order_id, description, bill_date, due_date, currency, exchange_rate, amount)
         values ($1, $2, 'Invoice for LC300 x2', current_date, current_date + 30, 'JPY', 0.8125, 30000000) returning id`,
        [supplierId, poId],
      ),
    );
    const [account] = await db.sys<{ id: string }>("insert into public.financial_accounts (name, account_type) values ('Main bank', 'bank') returning id");
    const pay = await db.as(team.finance, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.payments (direction, payment_type, amount, currency, exchange_rate, method, account_id, paid_on, supplier_bill_id)
         values ('out', 'supplier_payment', 9000000, 'JPY', 0.8125, 'bank_transfer', $1, current_date, $2) returning id`,
        [account.id, bill.id],
      ),
    );
    await db.as(team.finance, (q) => q("select app.confirm_payment($1)", [pay.id]));
    const [p] = await db.as(team.finance, (q) =>
      q<{ outstanding_bdt: string; paid_bdt: string }>("select outstanding_bdt, paid_bdt from public.v_supplier_payables where bill_id = $1", [bill.id]),
    );
    expect(Number(p.paid_bdt)).toBe(7_312_500);
    expect(Number(p.outstanding_bdt)).toBe(24_375_000 - 7_312_500);
    await rejects(
      db.as(team.finance, (q) => q("update public.supplier_bills set status = 'void', void_reason = 'x' where id = $1", [bill.id])),
      /Void the payments/,
    );
  });
});
