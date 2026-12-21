import { createEmployee, type Query, type TestDb } from "./db";

export interface Team {
  owner: string;
  gm: string;
  salesManager: string;
  rep: string;
  rep2: string;
  inventory: string;
  procurement: string;
  finance: string;
  auditor: string;
}

/** One employee per relevant role. Values are auth user ids. */
export async function createTeam(db: TestDb): Promise<Team> {
  const ids = {} as Team;
  const make = async (key: keyof Team, name: string, roles: string[]) => {
    ids[key] = (await createEmployee(db, name, roles)).userId;
  };
  await make("owner", "Owner User", ["owner"]);
  await make("gm", "General Manager", ["general_manager"]);
  await make("salesManager", "Sales Manager", ["sales_manager"]);
  await make("rep", "Sales Rep One", ["sales_representative"]);
  await make("rep2", "Sales Rep Two", ["sales_representative"]);
  await make("inventory", "Inventory Manager", ["inventory_manager"]);
  await make("procurement", "Procurement Officer", ["procurement_officer"]);
  await make("finance", "Finance Officer", ["finance_officer"]);
  await make("auditor", "Auditor", ["auditor"]);
  return ids;
}

export async function one<T = Record<string, unknown>>(q: Query, sql: string, params?: unknown[]): Promise<T> {
  const rows = await q<T>(sql, params);
  if (rows.length !== 1) throw new Error(`Expected one row, got ${rows.length} for: ${sql}`);
  return rows[0];
}

let chassis = 1000;

/** Brand/model ids (created on demand as the database owner). */
export async function brandModel(db: TestDb, brand = "Toyota", model = "Alphard") {
  const [b] = await db.sys<{ id: string }>(
    `insert into public.vehicle_brands (name) values ($1)
     on conflict (lower(name)) do update set name = excluded.name returning id`,
    [brand],
  );
  const [m] = await db.sys<{ id: string }>(
    `insert into public.vehicle_models (brand_id, name) values ($1, $2)
     on conflict (brand_id, lower(name)) do update set name = excluded.name returning id`,
    [b.id, model],
  );
  return { brandId: b.id, modelId: m.id };
}

/** Create a vehicle as the inventory manager and walk it to ready_for_sale. */
export async function readyVehicle(
  db: TestDb,
  team: Team,
  opts: { price?: number; testDrive?: boolean } = {},
): Promise<string> {
  const { brandId, modelId } = await brandModel(db);
  chassis += 1;
  const vehicleId = await db.as(team.inventory, async (q) => {
    const v = await one<{ id: string }>(
      q,
      `insert into public.vehicles (brand_id, model_id, model_year, chassis_no, fuel_type, transmission,
         body_type, condition, test_drive_allowed)
       values ($1, $2, 2023, $3, 'hybrid', 'automatic', 'mpv', 'reconditioned', $4) returning id`,
      [brandId, modelId, `AGH30-${chassis}`, opts.testDrive ?? false],
    );
    for (const s of ["received", "under_inspection", "ready_for_sale"]) {
      await q("select app.change_vehicle_status($1, $2, 'test')", [v.id, s]);
    }
    return v.id;
  });
  if (opts.price) {
    await db.as(team.salesManager, (q) =>
      q("update public.vehicles set listed_price = $2, price_on_request = false where id = $1", [vehicleId, opts.price]),
    );
  }
  return vehicleId;
}

/** Customer + lead owned by the given salesperson. */
export async function customerWithLead(db: TestDb, userId: string, phone: string) {
  return db.as(userId, async (q) => {
    const me = await one<{ id: string }>(q, "select app.me() as id");
    const c = await one<{ id: string }>(
      q,
      `insert into public.customers (full_name, phone, source, assigned_employee_id)
       values ('Sample Customer', $1, 'walk_in', $2) returning id`,
      [phone, me.id],
    );
    const l = await one<{ id: string }>(
      q,
      `insert into public.leads (customer_id, source, assigned_employee_id) values ($1, 'walk_in', $2) returning id`,
      [c.id, me.id],
    );
    return { customerId: c.id, leadId: l.id };
  });
}

export async function setPolicies(db: TestDb, values: Record<string, unknown>) {
  const keys = Object.keys(values);
  const sets = keys.map((k, i) => `${k} = $${i + 1}`).join(", ");
  await db.sys(`update public.business_policies set ${sets} where id`, Object.values(values));
}

export async function cashAccount(db: TestDb): Promise<string> {
  const [a] = await db.sys<{ id: string }>(
    `insert into public.financial_accounts (name, account_type) values ('Cash ' || gen_random_uuid(), 'cash') returning id`,
  );
  return a.id;
}
