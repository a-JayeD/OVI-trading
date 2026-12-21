/** Acceptance Test 2 (customer enquiry) and appointment rules. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, rejects, type TestDb } from "../helpers/db";
import { createTeam, customerWithLead, one, readyVehicle, type Team } from "../helpers/fixtures";

let db: TestDb;
let team: Team;

beforeAll(async () => {
  db = await createTestDb();
  team = await createTeam(db);
});
afterAll(() => db.close());

describe("customers", () => {
  it("prevents duplicates by normalised phone number", async () => {
    await customerWithLead(db, team.rep, "01712-345678");
    await rejects(customerWithLead(db, team.rep2, "+880 1712 345678"), /customers_phone_uq/);
  });

  it("salespeople only see their own customers and leads; managers see all", async () => {
    await customerWithLead(db, team.rep2, "01812345678");
    const repSees = await db.as(team.rep, (q) => q("select phone from public.customers"));
    expect(repSees.map((r) => r.phone)).toEqual(["01712-345678"]);
    const managerSees = await db.as(team.salesManager, (q) => q("select id from public.customers"));
    expect(managerSees).toHaveLength(2);
  });

  it("finance can identify customers on financial records but cannot edit them", async () => {
    const seen = await db.as(team.finance, (q) => q("select id from public.customers"));
    expect(seen.length).toBeGreaterThan(0);
    const updated = await db.as(team.finance, (q) => q("update public.customers set notes = 'x' returning id"));
    expect(updated).toHaveLength(0);
    expect(await db.as(team.finance, (q) => q("select id from public.leads"))).toHaveLength(0);
  });

  it("a salesperson cannot hand a lead to someone else without crm.assign", async () => {
    const { leadId } = await customerWithLead(db, team.rep, "01912345678");
    const [rep2] = await db.sys<{ id: string }>("select id from public.employees where user_id = $1", [team.rep2]);
    await rejects(
      db.as(team.rep, (q) => q("update public.leads set assigned_employee_id = $2 where id = $1", [leadId, rep2.id])),
      /row-level security/,
    );
    await db.as(team.salesManager, (q) => q("update public.leads set assigned_employee_id = $2 where id = $1", [leadId, rep2.id]));
    const history = await db.sys("select from_employee, to_employee from public.lead_assignments where lead_id = $1 order by id", [leadId]);
    expect(history).toHaveLength(2);
    const notes = await db.sys("select kind from public.notifications where employee_id = $1 and kind = 'lead_assigned'", [rep2.id]);
    expect(notes.length).toBeGreaterThan(0);
  });

  it("merges duplicates only with permission, keeping history", async () => {
    const a = await customerWithLead(db, team.salesManager, "01300000001");
    const b = await customerWithLead(db, team.salesManager, "01300000002");
    await rejects(db.as(team.rep, (q) => q("select app.merge_customers($1, $2)", [a.customerId, b.customerId])), /crm.merge/);
    await db.as(team.salesManager, (q) => q("select app.merge_customers($1, $2)", [a.customerId, b.customerId]));
    const [lead] = await db.sys<{ customer_id: string }>("select customer_id from public.leads where id = $1", [a.leadId]);
    expect(lead.customer_id).toBe(b.customerId);
  });
});

describe("leads and follow-ups", () => {
  it("follow-ups drive next_follow_up_at and completing them clears it", async () => {
    const { customerId, leadId } = await customerWithLead(db, team.rep, "01400000001");
    const activity = await db.as(team.rep, (q) =>
      one<{ id: string }>(
        q,
        `insert into public.lead_activities (lead_id, customer_id, activity_type, summary, due_at, employee_id)
         values ($1, $2, 'follow_up', 'Call back about financing', now() + interval '2 days', app.me()) returning id`,
        [leadId, customerId],
      ),
    );
    let [lead] = await db.sys<{ next_follow_up_at: Date | null }>("select next_follow_up_at from public.leads where id = $1", [leadId]);
    expect(lead.next_follow_up_at).not.toBeNull();
    await db.as(team.rep, (q) => q("update public.lead_activities set completed_at = now(), outcome = 'Spoke' where id = $1", [activity.id]));
    [lead] = await db.sys("select next_follow_up_at from public.leads where id = $1", [leadId]);
    expect(lead.next_follow_up_at).toBeNull();
  });

  it("losing a lead requires a reason; winning happens only through a sale", async () => {
    const { leadId } = await customerWithLead(db, team.rep, "01400000002");
    await rejects(db.as(team.rep, (q) => q("update public.leads set stage = 'lost' where id = $1", [leadId])), /loss reason/);
    await rejects(db.as(team.rep, (q) => q("update public.leads set stage = 'won' where id = $1", [leadId])), /automatically when a sale/);
    await db.as(team.rep, (q) => q("update public.leads set stage = 'lost', lost_reason = 'price' where id = $1", [leadId]));
    const [l] = await db.sys<{ closed_at: Date | null }>("select closed_at from public.leads where id = $1", [leadId]);
    expect(l.closed_at).not.toBeNull();
  });

  it("website enquiries create a customer and an unassigned lead", async () => {
    const leadNo = await db.anon(async (q) =>
      (await one<{ n: string }>(
        q,
        "select app.public_submit_enquiry('Web Visitor', '01600000009', null, 'Price for Alphard?', null, 'price_request', null) as n",
      )).n,
    );
    expect(leadNo).toMatch(/^LD-/);
    const [l] = await db.sys<{ source: string; priority: string; assigned_employee_id: string | null }>(
      "select source, priority, assigned_employee_id from public.leads where lead_no = $1",
      [leadNo],
    );
    expect(l).toEqual({ source: "website", priority: "high", assigned_employee_id: null });
  });
});

describe("appointments", () => {
  it("prevents double-booking an employee", async () => {
    const { customerId } = await customerWithLead(db, team.rep, "01700000101");
    const book = (start: string, end: string) =>
      db.as(team.rep, (q) =>
        q(`insert into public.appointments (customer_id, employee_id, starts_at, ends_at)
           values ($1, app.me(), $2, $3)`, [customerId, start, end]),
      );
    await book("2030-01-10T10:00:00+06:00", "2030-01-10T11:00:00+06:00");
    await rejects(book("2030-01-10T10:30:00+06:00", "2030-01-10T11:30:00+06:00"), /appointments_employee_no_overlap/);
    await book("2030-01-10T11:00:00+06:00", "2030-01-10T12:00:00+06:00");
  });

  it("test drives are only possible for vehicles that allow them", async () => {
    const noDrive = await readyVehicle(db, team, { testDrive: false });
    const { customerId } = await customerWithLead(db, team.rep, "01700000102");
    await rejects(
      db.as(team.rep, (q) =>
        q(`insert into public.appointments (appointment_type, customer_id, vehicle_id, employee_id, starts_at, ends_at)
           values ('test_drive', $1, $2, app.me(), '2030-02-01T10:00:00+06:00', '2030-02-01T10:30:00+06:00')`, [customerId, noDrive]),
      ),
      /not available for test drives/,
    );
  });
});
