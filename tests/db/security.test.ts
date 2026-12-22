/**
 * Acceptance Test 5 (financial visibility) and Test 7 (data security):
 * restricted data stays protected even when the frontend is bypassed and SQL
 * is issued directly with a valid user session.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createEmployee, createTestDb, rejects, type TestDb } from "../helpers/db";
import { createTeam, one, readyVehicle, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let vehicleId: string;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  vehicleId = await readyVehicle(db, team, { price: 18_500_000 });
  await db.sys(
    `insert into public.vehicle_costs (vehicle_id, category, currency, exchange_rate, amount)
     values ($1, 'purchase_price', 'JPY', 0.81, 12000000)`,
    [vehicleId],
  );
  await db.sys(
    "update public.vehicles set is_public = true, public_description = 'Pristine', internal_notes = 'SECRET-NOTE' where id = $1",
    [vehicleId],
  );
});
afterAll(() => db.close());

describe("anonymous visitors", () => {
  it("cannot read any table directly", async () => {
    for (const table of ["vehicles", "customers", "vehicle_costs", "employees", "payments", "partners"]) {
      await rejects(db.anon((q) => q(`select * from public.${table}`)), /permission denied/);
    }
  });

  it("can browse the public catalogue without internal fields", async () => {
    const rows = await db.anon((q) => q("select * from app.public_catalogue()"));
    expect(rows).toHaveLength(1);
    const listing = rows[0];
    expect(listing.listing_status).toBe("available");
    expect(Number(listing.price)).toBe(18_500_000);
    const json = JSON.stringify(listing);
    expect(json).not.toContain("SECRET-NOTE");
    expect(Object.keys(listing)).not.toEqual(expect.arrayContaining(["internal_notes", "chassis_no", "id"]));
  });

  it("sorts the catalogue and shows photo credits only for published cars", async () => {
    await db.sys("insert into public.vehicle_images (vehicle_id, storage_path, mime_type, size_bytes, is_primary, credit) values ($1, 'vehicles/credit-test.jpg', 'image/jpeg', 10, true, 'Photo: A. Person, CC BY-SA 4.0')", [vehicleId]);
    const [listing] = await db.anon((q) => q("select * from app.public_catalogue(p_sort => 'price_desc')"));
    const credits = () => db.anon((q) => q("select * from app.public_image_credits($1)", [listing.stock_no]));
    expect((await credits())[0].credit).toBe("Photo: A. Person, CC BY-SA 4.0");
    await db.sys("update public.vehicles set is_public = false where id = $1", [vehicleId]);
    expect(await credits()).toHaveLength(0);
    await db.sys("update public.vehicles set is_public = true where id = $1", [vehicleId]);
  });

  it("does not see hidden vehicles", async () => {
    await db.sys("update public.vehicles set is_public = false where id = $1", [vehicleId]);
    const rows = await db.anon((q) => q("select * from app.public_catalogue()"));
    expect(rows).toHaveLength(0);
    await db.sys("update public.vehicles set is_public = true where id = $1", [vehicleId]);
  });

  it("cannot call internal workflow functions", async () => {
    await rejects(db.anon((q) => q("select app.change_vehicle_status($1, 'archived', null)", [vehicleId])), /permission denied/);
  });
});

describe("salesperson restrictions", () => {
  it("sees the vehicle but not its purchase cost, landed cost or supplier", async () => {
    await db.as(team.rep, async (q) => {
      expect(await q("select id from public.vehicles where id = $1", [vehicleId])).toHaveLength(1);
      expect(await q("select * from public.vehicle_costs")).toHaveLength(0);
      expect(await q("select * from public.v_vehicle_landed_cost")).toHaveLength(0);
      expect(await q("select * from public.v_vehicle_profitability")).toHaveLength(0);
      expect(await q("select * from public.vehicle_acquisitions")).toHaveLength(0);
      expect(await q("select * from public.partners")).toHaveLength(0);
    });
  });

  it("management can see the same cost data", async () => {
    await db.as(team.gm, async (q) => {
      const cost = await one<{ projected_cost: string }>(
        q,
        "select projected_cost from public.v_vehicle_landed_cost where vehicle_id = $1",
        [vehicleId],
      );
      expect(Number(cost.projected_cost)).toBe(9_720_000);
    });
  });

  it("cannot change vehicle status or price by direct update", async () => {
    await rejects(
      db.as(team.rep, (q) => q("update public.vehicles set status = 'sold' where id = $1", [vehicleId])),
      /permission denied/,
    );
    const updated = await db.as(team.rep, (q) =>
      q("update public.vehicles set listed_price = 1 where id = $1 returning id", [vehicleId]),
    );
    expect(updated).toHaveLength(0); // RLS: no inventory.edit → row not updatable
  });

  it("cannot read the audit log or approve anything", async () => {
    expect(await db.as(team.rep, (q) => q("select * from audit.audit_logs"))).toHaveLength(0);
    await rejects(db.as(team.rep, (q) => q("select app.confirm_payment(gen_random_uuid())")), /finance.payments.confirm/);
  });

  it("cannot grant themselves roles", async () => {
    await rejects(
      db.as(team.rep, (q) =>
        q(`insert into public.employee_roles (employee_id, role_id)
           select app.me(), id from public.roles where code = 'owner'`),
      ),
      /row-level security|Only an Owner/,
    );
  });
});

describe("role management guard rails", () => {
  it("a general manager (team.manage) cannot grant the Owner role", async () => {
    const target = await createEmployee(db, "New Hire", ["sales_representative"]);
    await rejects(
      db.as(team.gm, (q) =>
        q(`insert into public.employee_roles (employee_id, role_id)
           select $1, id from public.roles where code = 'owner'`, [target.employeeId]),
      ),
      /Only an Owner/,
    );
  });

  it("the last active owner cannot be removed", async () => {
    await rejects(
      db.as(team.owner, (q) =>
        q(`delete from public.employee_roles er using public.roles r
           where r.id = er.role_id and r.code = 'owner'`),
      ),
      /At least one active Owner/,
    );
  });

  it("suspended employees lose all access immediately", async () => {
    const temp = await createEmployee(db, "Temp Manager", ["general_manager"]);
    expect(await db.as(temp.userId, (q) => q("select id from public.vehicles"))).not.toHaveLength(0);
    await db.sys("update public.employees set account_status = 'suspended' where id = $1", [temp.employeeId]);
    expect(await db.as(temp.userId, (q) => q("select id from public.vehicles"))).toHaveLength(0);
    expect(await db.as(temp.userId, (q) => q("select * from public.customers"))).toHaveLength(0);
  });
});

describe("auditor", () => {
  it("can read but not write", async () => {
    await db.as(team.auditor, async (q) => {
      expect((await q("select * from public.vehicle_costs")).length).toBeGreaterThan(0);
      expect((await q("select * from audit.audit_logs limit 1")).length).toBe(1);
    });
    const res = await db.as(team.auditor, (q) =>
      q("update public.vehicles set variant = 'x' where id = $1 returning id", [vehicleId]),
    );
    expect(res).toHaveLength(0);
  });
});
