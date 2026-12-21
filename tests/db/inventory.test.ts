/** Acceptance Test 1 (vehicle acquisition) — inventory rules and lifecycle. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type TestDb } from "../helpers/db";
import { brandModel, createTeam, one, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;
let brandId: string;
let modelId: string;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
  ({ brandId, modelId } = await brandModel(db, "Lexus", "RX"));
});
afterAll(() => db.close());

const insertVehicle = (chassis: string | null, extra = "") =>
  `insert into public.vehicles (brand_id, model_id, model_year, chassis_no, fuel_type, condition${extra ? ", " + extra.split("=")[0] : ""})
   values ('${brandId}', '${modelId}', 2024, ${chassis === null ? "null" : `'${chassis}'`}, 'hybrid', 'brand_new'${extra ? ", " + extra.split("=")[1] : ""})
   returning id, stock_no, status`;

describe("vehicle records", () => {
  it("assigns a unique stock number and records creation history", async () => {
    const v = await db.as(team.inventory, (q) => one<{ id: string; stock_no: string; status: string }>(q, insertVehicle("LX-0001")));
    expect(v.stock_no).toMatch(/^VH-\d{4}-\d{5}$/);
    expect(v.status).toBe("draft");
    const history = await db.as(team.inventory, (q) =>
      q("select source, to_status, changed_by from public.vehicle_status_history where vehicle_id = $1", [v.id]),
    );
    expect(history).toEqual([expect.objectContaining({ source: "created", to_status: "draft" })]);
    expect(history[0].changed_by).not.toBeNull();
  });

  it("rejects duplicate chassis numbers regardless of spacing or case", async () => {
    await rejects(db.as(team.inventory, (q) => q(insertVehicle("lx 0001"))), /vehicles_chassis_uq/);
  });

  it("rejects unknown lookup values", async () => {
    await rejects(
      db.as(team.inventory, (q) => q(insertVehicle("LX-0002").replace("'hybrid'", "'steam'"))),
      /foreign key/,
    );
  });

  it("new vehicles cannot start as Ready for Sale", async () => {
    await rejects(db.as(team.inventory, (q) => q(insertVehicle("LX-0003", "status='ready_for_sale'"))), /must start as/);
  });

  it("cannot be deleted", async () => {
    await rejects(db.sys("delete from public.vehicles"), /cannot be deleted/);
  });
});

describe("status lifecycle", () => {
  let id: string;
  beforeAll(async () => {
    id = (await db.as(team.inventory, (q) => one<{ id: string }>(q, insertVehicle("LX-0100")))).id;
  });

  it("follows configured transitions with a full history", async () => {
    await db.as(team.inventory, async (q) => {
      for (const s of ["ordered", "in_transit", "arrived", "customs_clearance", "received", "under_inspection", "ready_for_sale"]) {
        await q("select app.change_vehicle_status($1, $2, $3)", [id, s, `moved to ${s}`]);
      }
    });
    const rows = await db.as(team.inventory, (q) =>
      q<{ to_status: string }>("select to_status from public.vehicle_status_history where vehicle_id = $1 order by id", [id]),
    );
    expect(rows.map((r) => r.to_status)).toEqual([
      "draft", "ordered", "in_transit", "arrived", "customs_clearance", "received", "under_inspection", "ready_for_sale",
    ]);
  });

  it("rejects transitions that are not configured", async () => {
    await rejects(db.as(team.inventory, (q) => q("select app.change_vehicle_status($1, 'in_transit')", [id])), /cannot move/);
  });

  it("never allows manual moves into workflow-controlled statuses", async () => {
    await rejects(db.as(team.owner, (q) => q("select app.change_vehicle_status($1, 'sold')", [id])), /set automatically/);
    await rejects(db.as(team.owner, (q) => q("select app.change_vehicle_status($1, 'reserved')", [id])), /set automatically/);
  });

  it("requires the change_status permission", async () => {
    await rejects(db.as(team.rep, (q) => q("select app.change_vehicle_status($1, 'under_inspection')", [id])), /inventory.change_status/);
  });

  it("pricing needs inventory.pricing; publishing needs inventory.publish", async () => {
    // inventory manager can edit but not price or publish
    await rejects(
      db.as(team.inventory, (q) => q("update public.vehicles set listed_price = 20000000 where id = $1", [id])),
      /inventory.pricing/,
    );
    await rejects(
      db.as(team.inventory, (q) => q("update public.vehicles set is_public = true where id = $1", [id])),
      /inventory.publish/,
    );
    await db.as(team.salesManager, (q) =>
      q("update public.vehicles set listed_price = 20000000, is_public = true where id = $1", [id]),
    );
  });

  it("vehicles still in the import pipeline cannot be published", async () => {
    const pipeline = (await db.as(team.inventory, (q) => one<{ id: string }>(q, insertVehicle("LX-0200")))).id;
    await rejects(
      db.as(team.salesManager, (q) => q("update public.vehicles set is_public = true where id = $1", [pipeline])),
      /received can be published/,
    );
  });
});
