/** Acceptance Test 6 — sensitive changes leave a traceable, tamper-proof audit trail. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, createTestDb, rejects, type TestDb } from "../helpers/db";
import { cashAccount, createTeam, customerWithLead, one, readyVehicle, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let vehicleId: string;

interface AuditRow {
  action: string;
  actor_employee_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  changed_fields: string[] | null;
}

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  vehicleId = await readyVehicle(db, team, { price: 15_000_000 });
});
afterAll(() => db.close());

const auditFor = (table: string, recordId: string) =>
  db.sys<AuditRow>(
    "select action, actor_employee_id, old_values, new_values, changed_fields from audit.audit_logs where table_name = $1 and record_id = $2 order by id",
    [table, recordId],
  );

describe("audit trail", () => {
  it("records selling price changes with before/after values and the actor", async () => {
    await db.as(team.salesManager, (q) => q("update public.vehicles set listed_price = 14500000 where id = $1", [vehicleId]));
    const rows = (await auditFor("vehicles", vehicleId)).filter((r) => r.changed_fields?.includes("listed_price"));
    const last = rows.at(-1)!;
    expect(last.old_values).toEqual({ listed_price: 15000000 });
    expect(last.new_values).toEqual({ listed_price: 14500000 });
    const [mgr] = await db.sys<{ id: string }>("select id from public.employees where user_id = $1", [team.salesManager]);
    expect(last.actor_employee_id).toBe(mgr.id);
  });

  it("records vehicle cost changes and voids", async () => {
    const line = await db.as(team.procurement, (q) =>
      one<{ id: string }>(q, "insert into public.vehicle_costs (vehicle_id, category, amount) values ($1, 'repair', 80000) returning id", [vehicleId]),
    );
    await db.as(team.gm, (q) => q("select app.void_vehicle_cost($1, 'Duplicate')", [line.id]));
    const actions = (await auditFor("vehicle_costs", line.id)).map((r) => r.action);
    expect(actions).toEqual(["insert", "update"]);
  });

  it("records role changes", async () => {
    const hire = await createEmployee(db, "Audit Hire", []);
    await db.as(team.gm, (q) =>
      q("insert into public.employee_roles (employee_id, role_id) select $1, id from public.roles where code = 'finance_officer'", [hire.employeeId]),
    );
    const rows = await db.sys<AuditRow>(
      "select action, new_values from audit.audit_logs where table_name = 'employee_roles' and new_values->>'employee_id' = $1",
      [hire.employeeId],
    );
    expect(rows.map((r) => r.action)).toContain("insert");
  });

  it("records reservations and payments", async () => {
    const { customerId } = await customerWithLead(db, team.salesManager, "01999000001");
    const resId = await db.as(team.salesManager, async (q) =>
      (await one<{ id: string }>(q, "select app.create_reservation($1, $2, null, null, null, 0, true, null) as id", [vehicleId, customerId])).id,
    );
    expect((await auditFor("reservations", resId)).map((r) => r.action)).toContain("insert");

    const account = await cashAccount(db);
    const pay = await db.as(team.finance, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, customer_id, reservation_id)
         values ('in', 'reservation_deposit', 100000, 'cash', $1, current_date, $2, $3) returning id`,
        [account, customerId, resId],
      ),
    );
    await db.as(team.finance, (q) => q("select app.confirm_payment($1)", [pay.id]));
    const rows = await auditFor("payments", pay.id);
    expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
    expect(rows[1].new_values).toMatchObject({ status: "confirmed" });
  });

  it("status changes are logged as workflow events", async () => {
    const rows = await db.sys(
      "select 1 from audit.audit_logs where action = 'vehicle.status_changed' and record_id = $1",
      [vehicleId],
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("cannot be edited or deleted — not even by the database owner", async () => {
    await rejects(db.sys("update audit.audit_logs set action = 'tampered'"), /append-only/);
    await rejects(db.sys("delete from audit.audit_logs"), /append-only/);
    await rejects(db.sys("truncate audit.audit_logs"), /append-only/);
    await rejects(db.as(team.owner, (q) => q("delete from audit.audit_logs")), /permission denied/);
  });
});
