/**
 * Demonstration data — SYNTHETIC SAMPLE RECORDS ONLY.
 *
 *   DEMO_MODE=true npm run db:seed:demo
 *
 * Creates sample employees (one per role), suppliers, vehicles across the
 * full lifecycle, leads, quotations, reservations, sales, payments and
 * expenses spread over the last six months, so every dashboard figure is
 * computed from real records. Vehicle models are examples of the categories
 * OVI Trading has advertised publicly — not a statement of actual stock.
 * Names, prices and figures are fictional.
 *
 * Refuses to run unless DEMO_MODE=true, and refuses to run twice.
 */
import postgres from "postgres";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "../src/lib/demo";

type Sql = postgres.TransactionSql<Record<string, unknown>>;

if (process.env.DEMO_MODE !== "true") {
  console.error("Refusing to seed: DEMO_MODE=true is required. Never seed a production database.");
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

// --------------------------------------------------------------- helpers
let seed = 20261201;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)]!;
const between = (a: number, b: number) => Math.round(a + rand() * (b - a));
const roundTo = (n: number, step: number) => Math.round(n / step) * step;
const daysAgo = (d: number, hour = 11) => {
  const t = new Date(Date.now() - d * 86400_000);
  t.setUTCHours(hour - 6, between(0, 59), 0, 0); // hour in Dhaka time
  return t;
};
const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

async function main() {
  const sql = postgres(url!, { max: 1, prepare: false, onnotice: () => undefined });
  try {
    const [{ n }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.employees where email like '%@demo.ovidrive.local'`;
    if (n > 0) {
      console.log("Demo data already present — nothing to do. (Reset the local database to reseed.)");
      return;
    }
    await sql.begin(async (tx) => {
      await seedAll(tx);
    });
    console.log("\n✔ Demo data created. Sign in with any demo account; password:", DEMO_PASSWORD);
  } finally {
    await sql.end();
  }
}

async function seedAll(sql: Sql) {
  const as = async (userId: string | null) => {
    await sql`select set_config('request.jwt.claims', ${userId ? JSON.stringify({ sub: userId, role: "authenticated" }) : ""}, true)`;
  };
  const flag = () => sql`select set_config('app.status_change', 'on', true)`;
  /** Backdate timestamps without firing triggers (no audit noise). */
  const quiet = async (fn: () => Promise<unknown>) => {
    await sql`set local session_replication_role = replica`;
    await fn();
    await sql`set local session_replication_role = origin`;
  };
  await as(null);
  await flag();

  // ------------------------------------------------------------ people
  console.log("• Employees");
  const people: Record<string, { name: string; role: string; position: string; dept: string }> = {
    "owner@demo.ovidrive.local": { name: "Demo Owner", role: "owner", position: "Managing Director", dept: "Management" },
    "gm@demo.ovidrive.local": { name: "Ayesha Rahman", role: "general_manager", position: "General Manager", dept: "Management" },
    "sales.manager@demo.ovidrive.local": { name: "Tanvir Ahmed", role: "sales_manager", position: "Head of Sales", dept: "Sales" },
    "sales.rep@demo.ovidrive.local": { name: "Nusrat Jahan", role: "sales_representative", position: "Sales Consultant", dept: "Sales" },
    "sales.rep2@demo.ovidrive.local": { name: "Imran Hossain", role: "sales_representative", position: "Sales Consultant", dept: "Sales" },
    "inventory@demo.ovidrive.local": { name: "Rafiq Chowdhury", role: "inventory_manager", position: "Inventory Manager", dept: "Operations" },
    "procurement@demo.ovidrive.local": { name: "Mehedi Hasan", role: "procurement_officer", position: "Import Officer", dept: "Operations" },
    "finance@demo.ovidrive.local": { name: "Sadia Islam", role: "finance_officer", position: "Accounts Officer", dept: "Finance" },
    "auditor@demo.ovidrive.local": { name: "External Auditor (Sample)", role: "auditor", position: "Auditor", dept: "Audit" },
  };
  const [branch] = await sql<{ id: string }[]>`select id from public.branches limit 1`;
  const users: Record<string, string> = {};
  const emps: Record<string, string> = {};
  let code = 1;
  for (const [email, p] of Object.entries(people)) {
    const [u] = await sql<{ id: string }[]>`
      insert into auth.users (email, encrypted_password, email_confirmed_at)
      values (${email}, extensions.crypt(${DEMO_PASSWORD}, extensions.gen_salt('bf', 10)), now()) returning id`;
    const [e] = await sql<{ id: string }[]>`
      insert into public.employees (user_id, employee_code, full_name, email, position, department, branch_id, account_status)
      values (${u.id}, ${"EMP-" + String(code++).padStart(4, "0")}, ${p.name}, ${email}, ${p.position}, ${p.dept}, ${branch.id}, 'active')
      returning id`;
    await sql`insert into public.employee_roles (employee_id, role_id) select ${e.id}, id from public.roles where code = ${p.role}`;
    users[email] = u.id;
    emps[email] = e.id;
  }
  if (DEMO_ACCOUNTS.some((a) => !users[a.email])) throw new Error("Demo account list out of sync");
  const U = {
    owner: users["owner@demo.ovidrive.local"]!, gm: users["gm@demo.ovidrive.local"]!,
    sm: users["sales.manager@demo.ovidrive.local"]!, rep: users["sales.rep@demo.ovidrive.local"]!,
    rep2: users["sales.rep2@demo.ovidrive.local"]!, inv: users["inventory@demo.ovidrive.local"]!,
    proc: users["procurement@demo.ovidrive.local"]!, fin: users["finance@demo.ovidrive.local"]!,
  };
  const E = {
    gm: emps["gm@demo.ovidrive.local"]!, sm: emps["sales.manager@demo.ovidrive.local"]!,
    rep: emps["sales.rep@demo.ovidrive.local"]!, rep2: emps["sales.rep2@demo.ovidrive.local"]!,
    inv: emps["inventory@demo.ovidrive.local"]!, proc: emps["procurement@demo.ovidrive.local"]!,
    fin: emps["finance@demo.ovidrive.local"]!,
  };
  const salesTeam = [E.sm, E.rep, E.rep, E.rep2, E.rep2];

  await sql`update public.employees set reporting_manager_id = ${E.sm} where id in (${E.rep}, ${E.rep2})`;
  await sql`update public.employees set reporting_manager_id = ${E.gm} where id in (${E.sm}, ${E.inv}, ${E.proc}, ${E.fin})`;

  // Sample policy configuration (still flagged as not reviewed by management)
  await sql`update public.business_policies set discount_auto_approve_pct = 1, discount_manager_limit_pct = 5,
              expense_approval_threshold = 1000000000000, reservation_default_days = 7 where id`;

  await as(U.gm);
  await flag();

  // ---------------------------------------------------------- accounts
  console.log("• Accounts & partners");
  const acct = async (name: string, type: string, institution: string | null, opening: number) =>
    (await sql<{ id: string }[]>`
      insert into public.financial_accounts (name, account_type, institution, account_ref, opening_balance, opened_on)
      values (${name}, ${type}, ${institution}, ${type === "cash" ? null : "••••" + between(1000, 9999)}, ${opening}, ${dateOnly(daysAgo(220))})
      returning id`)[0]!.id;
  const A = {
    cash: await acct("Cash in hand (Sample)", "cash", null, 1_500_000),
    bank: await acct("Current account — Sample Bank", "bank", "Sample Bank PLC", 45_000_000),
    lc: await acct("Import LC account — Sample Bank", "bank", "Sample Bank PLC", 120_000_000),
    mfs: await acct("Merchant wallet (Sample)", "mobile_financial", "Sample MFS", 0),
  };

  const partner = async (name: string, types: string[], country: string, contact: string, status = "active") =>
    (await sql<{ id: string }[]>`
      insert into public.partners (name, partner_types, country, contact_person, email, phone, relationship_status, notes)
      values (${name}, ${types}, ${country}, ${contact}, ${"contact@" + name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "") + ".example.com"},
              ${"+00 000 000 " + between(1000, 9999)}, ${status}, 'Synthetic sample partner for demonstration.')
      returning id`)[0]!.id;
  const P = {
    jp: await partner("Sample Auto Export Co. (Japan)", ["vehicle_supplier"], "Japan", "Sample Contact"),
    uk: await partner("Sample Prestige Cars Ltd (UK)", ["vehicle_supplier"], "United Kingdom", "Sample Contact"),
    ae: await partner("Demo Motors Trading FZE (UAE)", ["vehicle_supplier"], "United Arab Emirates", "Sample Contact"),
    ship: await partner("Demo Shipping Line", ["shipping"], "Singapore", "Booking Desk"),
    cf: await partner("Sample C&F Agency", ["clearing_agent"], "Bangladesh", "Clearing Desk"),
    insp: await partner("Sample Vehicle Inspection Services", ["inspection"], "Japan", "Inspection Desk"),
    fin: await partner("Sample Finance Partner (unconfirmed)", ["financial_institution"], "Bangladesh", "Relationship Manager", "prospective"),
  };

  // ------------------------------------------------------ brands/models
  console.log("• Brands & models");
  const catalogue: Record<string, [string, string][]> = {
    Toyota: [["Alphard", "Japan"], ["Vellfire", "Japan"], ["Land Cruiser", "Japan"], ["Land Cruiser Prado", "Japan"], ["Harrier", "Japan"], ["Crown", "Japan"]],
    Lexus: [["RX", "Japan"], ["LX", "Japan"], ["NX", "Japan"]],
    BMW: [["X7", "Germany"], ["X5", "Germany"], ["7 Series", "Germany"]],
    "Mercedes-Benz": [["S-Class", "Germany"], ["GLE", "Germany"], ["G-Class", "Germany"]],
    "Land Rover": [["Range Rover", "United Kingdom"], ["Range Rover Sport", "United Kingdom"]],
    Bentley: [["Bentayga", "United Kingdom"]],
  };
  const models: Record<string, { brandId: string; modelId: string }> = {};
  const brandOf = (key: string) => Object.keys(catalogue).find((b) => key.startsWith(b + " ")) ?? key;
  for (const [brand, list] of Object.entries(catalogue)) {
    const [b] = await sql<{ id: string }[]>`insert into public.vehicle_brands (name, country) values (${brand}, ${list[0]![1]}) returning id`;
    for (const [model] of list) {
      const [m] = await sql<{ id: string }[]>`insert into public.vehicle_models (brand_id, name) values (${b.id}, ${model}) returning id`;
      models[`${brand} ${model}`] = { brandId: b.id, modelId: m.id };
    }
  }

  // ------------------------------------------------------------ vehicles
  console.log("• Vehicles, costs & import tracking");
  type Spec = {
    key: string; variant: string; year: number; body: string; fuel: string; cc: number; drive: string; seats: number;
    condition: "brand_new" | "reconditioned" | "used"; grade?: string; km: number; ext: string; int: string;
    price: number; buyCur: "JPY" | "GBP" | "AED"; rate: number; buy: number; supplier: string; origin: string;
    features: string[];
  };
  const specs: Spec[] = [
    { key: "Toyota Alphard", variant: "Executive Lounge", year: 2024, body: "mpv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 7, condition: "reconditioned", grade: "5", km: 4200, ext: "Precious Black Pearl", int: "Sunset Brown", price: 21_500_000, buyCur: "JPY", rate: 0.81, buy: 9_800_000, supplier: P.jp, origin: "Japan", features: ["Executive lounge seats", "Rear entertainment", "JBL audio", "Panoramic view monitor"] },
    { key: "Toyota Alphard", variant: "Z Premier", year: 2023, body: "mpv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 7, condition: "reconditioned", grade: "4.5", km: 11800, ext: "White Pearl", int: "Black", price: 17_900_000, buyCur: "JPY", rate: 0.81, buy: 8_100_000, supplier: P.jp, origin: "Japan", features: ["Twin moonroof", "Power ottomans", "Digital inner mirror"] },
    { key: "Toyota Vellfire", variant: "Z Premier", year: 2024, body: "mpv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 7, condition: "reconditioned", grade: "5", km: 2900, ext: "Black", int: "Sunset Brown", price: 20_800_000, buyCur: "JPY", rate: 0.81, buy: 9_400_000, supplier: P.jp, origin: "Japan", features: ["Executive lounge seats", "Head-up display", "Rear entertainment"] },
    { key: "Toyota Vellfire", variant: "Executive Lounge", year: 2023, body: "mpv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 7, condition: "reconditioned", grade: "4.5", km: 9600, ext: "Precious Black Pearl", int: "Black", price: 18_600_000, buyCur: "JPY", rate: 0.81, buy: 8_350_000, supplier: P.jp, origin: "Japan", features: ["Rear entertainment", "Power sliding doors"] },
    { key: "Toyota Land Cruiser", variant: "ZX 300", year: 2024, body: "suv", fuel: "petrol", cc: 3445, drive: "four_wd", seats: 7, condition: "reconditioned", grade: "5", km: 3100, ext: "Precious White Pearl", int: "Black", price: 42_500_000, buyCur: "JPY", rate: 0.81, buy: 15_900_000, supplier: P.jp, origin: "Japan", features: ["Multi-terrain select", "Fingerprint start", "JBL audio", "Cool box"] },
    { key: "Toyota Land Cruiser", variant: "GR Sport", year: 2023, body: "suv", fuel: "diesel", cc: 3345, drive: "four_wd", seats: 5, condition: "reconditioned", grade: "4.5", km: 14200, ext: "Black", int: "Black/Red", price: 39_800_000, buyCur: "AED", rate: 33.2, buy: 395_000, supplier: P.ae, origin: "United Arab Emirates", features: ["E-KDSS", "Front & rear diff locks", "GR styling"] },
    { key: "Toyota Land Cruiser Prado", variant: "TX-L", year: 2024, body: "suv", fuel: "diesel", cc: 2754, drive: "four_wd", seats: 7, condition: "reconditioned", grade: "4.5", km: 6800, ext: "Graphite", int: "Beige", price: 18_200_000, buyCur: "JPY", rate: 0.81, buy: 7_200_000, supplier: P.jp, origin: "Japan", features: ["Crawl control", "Sunroof", "Cooled seats"] },
    { key: "Toyota Harrier", variant: "Z Leather Package", year: 2023, body: "suv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 5, condition: "reconditioned", grade: "4.5", km: 12400, ext: "Precious Black Pearl", int: "Brown", price: 7_950_000, buyCur: "JPY", rate: 0.81, buy: 4_150_000, supplier: P.jp, origin: "Japan", features: ["Panoramic roof", "JBL audio", "Digital mirror"] },
    { key: "Toyota Crown", variant: "Crossover RS", year: 2024, body: "sedan", fuel: "hybrid", cc: 2393, drive: "awd", seats: 5, condition: "reconditioned", grade: "5", km: 3800, ext: "Bi-tone Black/Gold", int: "Black", price: 11_400_000, buyCur: "JPY", rate: 0.81, buy: 5_600_000, supplier: P.jp, origin: "Japan", features: ["Dual-boost hybrid", "Head-up display"] },
    { key: "Lexus RX", variant: "RX 350h Luxury", year: 2024, body: "suv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 5, condition: "reconditioned", grade: "5", km: 2400, ext: "Sonic Quartz", int: "Hazel", price: 16_800_000, buyCur: "JPY", rate: 0.81, buy: 7_650_000, supplier: P.jp, origin: "Japan", features: ["Mark Levinson audio", "Panoramic roof", "Head-up display"] },
    { key: "Lexus RX", variant: "RX 500h F Sport", year: 2023, body: "suv", fuel: "hybrid", cc: 2393, drive: "awd", seats: 5, condition: "reconditioned", grade: "4.5", km: 9200, ext: "Graphite Black", int: "Black/White", price: 18_900_000, buyCur: "JPY", rate: 0.81, buy: 8_600_000, supplier: P.jp, origin: "Japan", features: ["DIRECT4 AWD", "Adaptive suspension"] },
    { key: "Lexus LX", variant: "LX 600 Executive", year: 2024, body: "suv", fuel: "petrol", cc: 3444, drive: "four_wd", seats: 4, condition: "reconditioned", grade: "5", km: 1800, ext: "Sonic Titanium", int: "Black/Ochre", price: 58_500_000, buyCur: "JPY", rate: 0.81, buy: 21_800_000, supplier: P.jp, origin: "Japan", features: ["Executive rear seats", "Mark Levinson 25 speakers", "Refrigerator"] },
    { key: "Lexus NX", variant: "NX 350h Version L", year: 2023, body: "suv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 5, condition: "reconditioned", grade: "4.5", km: 15200, ext: "White Nova", int: "Rich Cream", price: 9_600_000, buyCur: "JPY", rate: 0.81, buy: 4_700_000, supplier: P.jp, origin: "Japan", features: ["Panoramic roof", "Mark Levinson audio"] },
    { key: "BMW X7", variant: "xDrive40i M Sport", year: 2024, body: "suv", fuel: "petrol", cc: 2998, drive: "awd", seats: 6, condition: "brand_new", km: 25, ext: "Carbon Black", int: "Tartufo", price: 34_500_000, buyCur: "GBP", rate: 155.4, buy: 92_000, supplier: P.uk, origin: "United Kingdom", features: ["Sky Lounge roof", "Bowers & Wilkins audio", "Captain's chairs"] },
    { key: "BMW X5", variant: "xDrive50e M Sport", year: 2024, body: "suv", fuel: "plug_in_hybrid", cc: 2998, drive: "awd", seats: 5, condition: "brand_new", km: 18, ext: "Mineral White", int: "Black", price: 21_800_000, buyCur: "GBP", rate: 155.4, buy: 64_500, supplier: P.uk, origin: "United Kingdom", features: ["Plug-in hybrid", "Harman Kardon audio"] },
    { key: "BMW 7 Series", variant: "i7 xDrive60", year: 2024, body: "sedan", fuel: "electric", cc: 1, drive: "awd", seats: 5, condition: "brand_new", km: 12, ext: "Oxide Grey", int: "Smoke White", price: 39_900_000, buyCur: "GBP", rate: 155.4, buy: 101_000, supplier: P.uk, origin: "United Kingdom", features: ["Theatre screen", "Executive lounge"] },
    { key: "Mercedes-Benz S-Class", variant: "S 580 4MATIC", year: 2024, body: "sedan", fuel: "petrol", cc: 3982, drive: "awd", seats: 5, condition: "brand_new", km: 30, ext: "Obsidian Black", int: "Macchiato Beige", price: 44_900_000, buyCur: "GBP", rate: 155.4, buy: 118_000, supplier: P.uk, origin: "United Kingdom", features: ["Executive rear package", "Burmester 4D audio"] },
    { key: "Mercedes-Benz GLE", variant: "GLE 450 4MATIC", year: 2023, body: "suv", fuel: "petrol", cc: 2999, drive: "awd", seats: 5, condition: "used", km: 21800, ext: "Polar White", int: "Black", price: 16_900_000, buyCur: "AED", rate: 33.2, buy: 248_000, supplier: P.ae, origin: "United Arab Emirates", features: ["Airmatic suspension", "Burmester audio"] },
    { key: "Mercedes-Benz G-Class", variant: "G 63 AMG", year: 2024, body: "suv", fuel: "petrol", cc: 3982, drive: "four_wd", seats: 5, condition: "brand_new", km: 40, ext: "Night Black Magno", int: "Red/Black", price: 72_000_000, buyCur: "AED", rate: 33.2, buy: 935_000, supplier: P.ae, origin: "United Arab Emirates", features: ["AMG Night package", "Burmester audio"] },
    { key: "Land Rover Range Rover", variant: "Autobiography LWB", year: 2024, body: "suv", fuel: "plug_in_hybrid", cc: 2996, drive: "awd", seats: 5, condition: "brand_new", km: 35, ext: "Santorini Black", int: "Perlino", price: 52_000_000, buyCur: "GBP", rate: 155.4, buy: 138_000, supplier: P.uk, origin: "United Kingdom", features: ["Executive class seating", "Meridian Signature audio"] },
    { key: "Land Rover Range Rover Sport", variant: "Dynamic HSE", year: 2023, body: "suv", fuel: "petrol", cc: 2996, drive: "awd", seats: 5, condition: "used", km: 18200, ext: "Varesine Blue", int: "Ebony", price: 24_500_000, buyCur: "GBP", rate: 155.4, buy: 66_000, supplier: P.uk, origin: "United Kingdom", features: ["Dynamic air suspension", "Meridian audio"] },
    { key: "Bentley Bentayga", variant: "EWB Azure", year: 2024, body: "suv", fuel: "petrol", cc: 3996, drive: "awd", seats: 4, condition: "brand_new", km: 50, ext: "Onyx", int: "Linen/Beluga", price: 96_000_000, buyCur: "GBP", rate: 155.4, buy: 215_000, supplier: P.uk, origin: "United Kingdom", features: ["Airline seats", "Naim audio", "Mulliner specification"] },
    { key: "Toyota Alphard", variant: "Executive Lounge", year: 2024, body: "mpv", fuel: "hybrid", cc: 2487, drive: "awd", seats: 7, condition: "reconditioned", grade: "5", km: 1800, ext: "Platinum White Pearl", int: "Black", price: 21_900_000, buyCur: "JPY", rate: 0.8, buy: 9_950_000, supplier: P.jp, origin: "Japan", features: ["Executive lounge seats", "Rear entertainment"] },
    { key: "Toyota Land Cruiser", variant: "ZX 300", year: 2024, body: "suv", fuel: "diesel", cc: 3345, drive: "four_wd", seats: 7, condition: "reconditioned", grade: "5", km: 2200, ext: "Precious White Pearl", int: "Neutral Beige", price: 43_500_000, buyCur: "JPY", rate: 0.8, buy: 16_400_000, supplier: P.jp, origin: "Japan", features: ["Multi-terrain select", "Rear entertainment"] },
  ];

  // Lifecycle plan per vehicle (index → plan)
  type Plan = { final: string; createdAgo: number; soldAgo?: number; delivered?: boolean; reservedAgo?: number };
  const plans: Plan[] = [
    { final: "delivered", createdAgo: 205, soldAgo: 160, delivered: true },  // Alphard EL 24
    { final: "delivered", createdAgo: 190, soldAgo: 128, delivered: true },  // Alphard Z
    { final: "ready_for_sale", createdAgo: 62 },                             // Vellfire Z
    { final: "delivered", createdAgo: 180, soldAgo: 96, delivered: true },   // Vellfire EL
    { final: "sold", createdAgo: 95, soldAgo: 21 },                          // LC300 ZX (overdue balance)
    { final: "reserved", createdAgo: 70, reservedAgo: 5 },                   // LC GR Sport (reserved, expiring)
    { final: "delivered", createdAgo: 150, soldAgo: 64, delivered: true },   // Prado
    { final: "ready_for_sale", createdAgo: 132 },                            // Harrier (ageing)
    { final: "delivered", createdAgo: 120, soldAgo: 44, delivered: true },   // Crown
    { final: "ready_for_sale", createdAgo: 41 },                             // RX 350h
    { final: "delivered", createdAgo: 110, soldAgo: 33, delivered: true },   // RX 500h
    { final: "under_inspection", createdAgo: 30 },                           // LX 600
    { final: "ready_for_sale", createdAgo: 104 },                            // NX (ageing)
    { final: "sold", createdAgo: 58, soldAgo: 9 },                           // X7 (pending delivery)
    { final: "ready_for_sale", createdAgo: 27 },                             // X5
    { final: "customs_clearance", createdAgo: 38 },                          // i7
    { final: "delivered", createdAgo: 160, soldAgo: 12, delivered: true },   // S-Class
    { final: "ready_for_sale", createdAgo: 84 },                             // GLE
    { final: "in_transit", createdAgo: 34 },                                 // G63 (delayed shipment)
    { final: "in_transit", createdAgo: 22 },                                 // Range Rover LWB
    { final: "received", createdAgo: 8 },                                    // RR Sport
    { final: "ordered", createdAgo: 12 },                                    // Bentayga
    { final: "sourcing", createdAgo: 4 },                                    // Alphard (sourcing)
    { final: "reserved", createdAgo: 55, reservedAgo: 2 },                   // LC300 diesel (pending approval)
  ];
  const path: Record<string, string[]> = {
    sourcing: ["sourcing"],
    ordered: ["ordered"],
    in_transit: ["ordered", "in_transit"],
    customs_clearance: ["ordered", "in_transit", "arrived", "customs_clearance"],
    received: ["ordered", "in_transit", "arrived", "customs_clearance", "received"],
    under_inspection: ["ordered", "in_transit", "arrived", "customs_clearance", "received", "under_inspection"],
    ready_for_sale: ["ordered", "in_transit", "arrived", "customs_clearance", "received", "under_inspection", "ready_for_sale"],
  };

  const vehicles: { id: string; spec: Spec; plan: Plan; stock: string; landed: number }[] = [];
  let chassis = 1;
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const plan = plans[i]!;
    const m = models[s.key]!;
    const isJapan = s.origin === "Japan";
    const chassisNo = isJapan
      ? `${s.key.includes("Alphard") || s.key.includes("Vellfire") ? "AAHH40" : s.key.includes("Land Cruiser") ? "VJA300" : "AXUH80"}-${String(400000 + chassis * 731).slice(0, 7)}`
      : `WB${String(chassis).padStart(2, "0")}SAMPLE${String(100000 + chassis * 977).slice(0, 6)}`;
    chassis++;
    const [v] = await sql<{ id: string; stock_no: string }[]>`
      insert into public.vehicles (brand_id, model_id, variant, model_year, manufacture_year, chassis_no, vin, engine_no,
        origin_country, import_source, exterior_color, interior_color, engine_cc, engine_config, fuel_type, transmission,
        drivetrain, body_type, mileage_km, seats, features, condition, auction_grade, mechanical_condition,
        exterior_condition, interior_condition, status, branch_id, test_drive_allowed, listed_price, price_on_request,
        is_public, public_description, specifications, created_by)
      values (${m.brandId}, ${m.modelId}, ${s.variant}, ${s.year}, ${s.year}, ${chassisNo},
        ${isJapan ? null : chassisNo}, ${"ENG" + between(100000, 999999)},
        ${s.origin}, ${isJapan ? "Japan auction" : s.origin === "United Kingdom" ? "UK dealer stock" : "UAE trader"},
        ${s.ext}, ${s.int}, ${s.fuel === "electric" ? null : s.cc}, ${s.fuel === "electric" ? "Dual electric motors" : s.cc > 3900 ? "V8 twin-turbo" : s.cc > 3300 ? "V6 twin-turbo" : "Inline / V6"},
        ${s.fuel}, 'automatic', ${s.drive}, ${s.body}, ${s.km}, ${s.seats}, ${s.features}, ${s.condition},
        ${s.grade ?? null}, ${"Excellent"}, ${s.condition === "used" ? "Very good — minor stone chips" : "Excellent"}, ${"Excellent"},
        'draft', ${branch.id}, ${["ready_for_sale"].includes(plan.final) && rand() > 0.4},
        ${s.price}, ${rand() > 0.55}, false,
        ${`${s.year} ${s.key} ${s.variant} in ${s.ext}. Sample listing for demonstration.`},
        ${sql.json({ "Fuel economy": s.fuel === "electric" ? "—" : "Sample figure", Warranty: s.condition === "brand_new" ? "Manufacturer (sample)" : "As per sale terms" })},
        ${E.inv})
      returning id, stock_no`;
    const created = daysAgo(plan.createdAgo, 10);
    await quiet(async () => {
      await sql`update public.vehicles set created_at = ${created} where id = ${v.id}`;
      await sql`update public.vehicle_status_history set changed_at = ${created} where vehicle_id = ${v.id}`;
    });

    // Walk the import/stock lifecycle with backdated history
    const pre = plan.final in path ? path[plan.final]! : path.ready_for_sale!;
    const steps = pre.length;
    for (let k = 0; k < steps; k++) {
      const status = pre[k]!;
      const endAgo = plan.final in path ? Math.max(1, Math.round(plan.createdAgo * 0.1)) : (plan.soldAgo ?? plan.reservedAgo ?? 10) + 5;
      const ago = Math.round(plan.createdAgo - ((plan.createdAgo - endAgo) * (k + 1)) / steps);
      const at = daysAgo(Math.max(ago, 0), 12);
      await flag();
      await sql`update public.vehicles set status = ${status} where id = ${v.id}`;
      await quiet(() => sql`update public.vehicles set status_changed_at = ${at} where id = ${v.id}`);
      await sql`insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_at, changed_by, source, remarks)
                values (${v.id}, ${k === 0 ? "draft" : pre[k - 1]!}, ${status}, ${at}, ${status === "ordered" ? E.proc : E.inv}, 'manual',
                        ${status === "ready_for_sale" ? "Inspection passed; approved for sale" : null})`;
    }

    // Acquisition + costs (purchase, freight, insurance, duty, port, C&F, transport, detailing)
    if (plan.final !== "sourcing") {
      await sql`insert into public.vehicle_acquisitions (vehicle_id, supplier_id, purchase_date, purchase_reference, auction_house, auction_lot_no, created_by)
                values (${v.id}, ${s.supplier}, ${dateOnly(daysAgo(plan.createdAgo - 2))}, ${"SUP-INV-" + between(10000, 99999)},
                        ${isJapan ? "Sample Auction House" : null}, ${isJapan ? String(between(10000, 99999)) : null}, ${E.proc})`;
      const lines: [string, string, number, number, boolean, string | null][] = [
        ["purchase_price", s.buyCur, s.rate, s.buy, false, s.supplier],
        ["shipping", "USD", 122, between(1800, 3200), false, P.ship],
        ["insurance", "BDT", 1, roundTo(s.buy * s.rate * 0.012, 100), false, null],
      ];
      const arrived = !["ordered", "in_transit"].includes(plan.final);
      const cleared = arrived && plan.final !== "customs_clearance";
      const base = s.buy * s.rate;
      const duty = roundTo(Math.max(s.price * 0.8 - base * 1.06, base * 0.6), 1000);
      if (cleared) {
        lines.push(["customs_duty", "BDT", 1, duty, false, P.cf]);
        lines.push(["port_handling", "BDT", 1, between(60, 140) * 1000, false, P.cf]);
        lines.push(["clearing_agent", "BDT", 1, between(45, 90) * 1000, false, P.cf]);
        lines.push(["transport", "BDT", 1, between(25, 55) * 1000, false, null]);
        if (["ready_for_sale", "reserved", "sold", "delivered"].includes(plan.final)) {
          lines.push(["refurbishment", "BDT", 1, between(30, 120) * 1000, false, null]);
        }
      } else {
        lines.push(["customs_duty", "BDT", 1, duty, true, P.cf]);
        lines.push(["port_handling", "BDT", 1, 100_000, true, P.cf]);
      }
      let landed = 0;
      for (const [cat, cur, rate, amount, est, partnerId] of lines) {
        await sql`insert into public.vehicle_costs (vehicle_id, category, currency, exchange_rate, amount, is_estimate, partner_id,
                    incurred_on, description, created_by)
                  values (${v.id}, ${cat}, ${cur}, ${rate}, ${amount}, ${est}, ${partnerId}, ${dateOnly(daysAgo(Math.max(plan.createdAgo - 5, 1)))},
                          ${est ? "Estimate pending final assessment" : null}, ${E.proc})`;
        landed += Math.round(amount * rate);
      }
      vehicles.push({ id: v.id, spec: s, plan, stock: v.stock_no, landed });
    } else {
      vehicles.push({ id: v.id, spec: s, plan, stock: v.stock_no, landed: 0 });
    }

    // Publish received, sellable stock to the website listing
    if (["ready_for_sale", "reserved"].includes(plan.final) || (plan.final === "delivered" && i === 0)) {
      await sql`update public.vehicles set is_public = true where id = ${v.id}`;
    }
  }

  // Purchase orders & shipments for pipeline vehicles
  const pipeline = vehicles.filter((v) => ["ordered", "in_transit", "customs_clearance"].includes(v.plan.final));
  for (const v of pipeline) {
    const [po] = await sql<{ id: string }[]>`
      insert into public.purchase_orders (supplier_id, status, currency, exchange_rate, payment_terms, expected_delivery_date,
        responsible_employee_id, submitted_at, approved_by, approved_at, created_by)
      values (${v.spec.supplier}, 'ordered', ${v.spec.buyCur}, ${v.spec.rate}, '30% advance, balance against shipping documents',
        ${dateOnly(daysAgo(v.plan.createdAgo - 45))}, ${E.proc}, ${daysAgo(v.plan.createdAgo)}, ${E.gm}, ${daysAgo(v.plan.createdAgo - 1)}, ${E.proc})
      returning id`;
    await sql`insert into public.purchase_order_items (purchase_order_id, vehicle_id, description, unit_price)
              values (${po.id}, ${v.id}, ${`${v.spec.year} ${v.spec.key} ${v.spec.variant}`}, ${v.spec.buy})`;
    await sql`update public.vehicle_acquisitions set purchase_order_id = ${po.id} where vehicle_id = ${v.id}`;
    const [bill] = await sql<{ id: string }[]>`
      insert into public.supplier_bills (supplier_invoice_no, supplier_id, purchase_order_id, vehicle_id, description, bill_date, due_date,
        currency, exchange_rate, amount, created_by)
      values (${"INV-" + between(10000, 99999)}, ${v.spec.supplier}, ${po.id}, ${v.id}, ${`Vehicle invoice — ${v.stock}`},
        ${dateOnly(daysAgo(v.plan.createdAgo - 3))}, ${dateOnly(daysAgo(v.plan.createdAgo - 40))}, ${v.spec.buyCur}, ${v.spec.rate}, ${v.spec.buy}, ${E.fin})
      returning id`;
    const [pay] = await sql<{ id: string }[]>`
      insert into public.payments (direction, payment_type, amount, currency, exchange_rate, method, account_id, paid_on, supplier_bill_id, notes)
      values ('out', 'supplier_payment', ${Math.round(v.spec.buy * 0.3)}, ${v.spec.buyCur}, ${v.spec.rate}, 'bank_transfer', ${A.lc},
        ${dateOnly(daysAgo(v.plan.createdAgo - 4))}, ${bill.id}, '30% advance (sample)')
      returning id`;
    await sql`update public.payments set status = 'confirmed', confirmed_by = ${E.fin}, confirmed_at = ${daysAgo(v.plan.createdAgo - 4)} where id = ${pay.id}`;
  }
  const g63 = vehicles[18]!;
  const rrLwb = vehicles[19]!;
  const i7 = vehicles[15]!;
  const shipment = async (vs: typeof vehicles, vessel: string, depAgo: number, etaAgo: number, status: string, clearance: string, docs: string, actualAgo: number | null) => {
    const [sh] = await sql<{ id: string }[]>`
      insert into public.shipments (reference, shipping_line, vessel_name, voyage_no, container_no, forwarder_partner_id, clearing_agent_id,
        departure_port, destination_port, departure_date, expected_arrival_date, actual_arrival_date, status, documents_status,
        clearance_status, notes, created_by)
      values (${"BL-SAMPLE-" + between(100000, 999999)}, 'Demo Shipping Line', ${vessel}, ${"V" + between(100, 999)},
        ${"DSLU" + between(1000000, 9999999)}, ${P.ship}, ${P.cf}, ${vs[0]!.spec.origin === "Japan" ? "Yokohama" : vs[0]!.spec.origin === "United Kingdom" ? "Southampton" : "Jebel Ali"},
        'Chattogram', ${dateOnly(daysAgo(depAgo))}, ${dateOnly(daysAgo(etaAgo))}, ${actualAgo === null ? null : dateOnly(daysAgo(actualAgo))},
        ${status}, ${docs}, ${clearance}, 'Sample shipment record', ${E.proc})
      returning id`;
    for (const v of vs) await sql`insert into public.shipment_vehicles (shipment_id, vehicle_id) values (${sh.id}, ${v.id})`;
  };
  await shipment([g63], "MV Sample Horizon", 28, 3, "in_transit", "not_started", "partial", null);          // delayed (ETA passed)
  await shipment([rrLwb], "MV Demo Meridian", 16, -9, "in_transit", "not_started", "complete", null);
  await shipment([i7], "MV Sample Navigator", 33, 8, "clearing", "in_progress", "complete", 7);

  // ----------------------------------------------------------- customers
  console.log("• Customers, leads & activities");
  const firstNames = ["Arif", "Shahriar", "Farzana", "Kamrul", "Nabila", "Zahid", "Rumana", "Asif", "Tahmina", "Fahim", "Sabrina", "Raihan", "Mahbub", "Lamia", "Sakib", "Nadia", "Rezaul", "Tasnim", "Habib", "Shirin", "Omar", "Priya", "Jamal", "Rubaiyat"];
  const lastNames = ["Karim", "Hossain", "Chowdhury", "Rahman", "Ahmed", "Siddiqui", "Islam", "Haque", "Talukder", "Khan", "Mahmud", "Kabir"];
  const companies = ["Sample Textiles Ltd", "Demo Holdings Ltd", "Sample Pharma Ltd", "Demo Logistics Ltd", "Sample Ceramics Ltd"];
  const sources = ["facebook", "facebook", "instagram", "website", "whatsapp", "whatsapp", "telephone", "walk_in", "walk_in", "referral", "existing_customer"];
  const customers: { id: string; owner: string; ownerUser: string }[] = [];
  const userOf: Record<string, string> = { [E.sm]: U.sm, [E.rep]: U.rep, [E.rep2]: U.rep2 };
  for (let i = 0; i < 34; i++) {
    const corporate = i % 7 === 3;
    const name = `${firstNames[i % firstNames.length]} ${lastNames[(i * 5) % lastNames.length]}`;
    const owner = salesTeam[i % salesTeam.length]!;
    await as(userOf[owner]!);
    const [c] = await sql<{ id: string }[]>`
      insert into public.customers (customer_type, full_name, company_name, designation, phone, email, city, preferred_channel,
        source, interests, assigned_employee_id, notes, created_by)
      values (${corporate ? "corporate" : "individual"}, ${name}, ${corporate ? companies[i % companies.length]! : null},
        ${corporate ? "Director" : null}, ${"0171" + String(5000000 + i * 7919).slice(0, 7)},
        ${name.toLowerCase().replace(/\s+/g, ".") + "@example.com"}, 'Dhaka', ${pick(["phone", "whatsapp", "whatsapp", "in_person"])},
        ${pick(sources)}, ${pick(["Luxury MPV for family", "Executive SUV", "Off-road capable SUV", "Chauffeur-driven sedan", "Hybrid preferred"])},
        ${owner}, '[Sample record]', ${owner})
      returning id`;
    customers.push({ id: c.id, owner, ownerUser: userOf[owner]! });
  }
  await as(U.gm);
  await flag();

  const stages = ["new", "contacted", "qualified", "showroom_visit", "test_drive", "quotation_sent", "negotiation"];
  const stockVehicles = vehicles.filter((v) => ["ready_for_sale", "under_inspection", "in_transit", "customs_clearance", "received"].includes(v.plan.final));
  const leads: { id: string; customer: (typeof customers)[number]; vehicleId: string | null }[] = [];

  // Leads that became sales (one per sold/delivered/reserved vehicle) + open/lost leads
  const dealVehicles = vehicles.filter((v) => ["sold", "delivered", "reserved"].includes(v.plan.final));
  let ci = 0;
  for (const v of dealVehicles) {
    const customer = customers[ci++]!;
    const createdAgo = (v.plan.soldAgo ?? v.plan.reservedAgo ?? 10) + between(12, 30);
    const [l] = await sql<{ id: string }[]>`
      insert into public.leads (customer_id, vehicle_id, interest_brand_id, interest_model_id, budget_min, budget_max, purchase_timeline,
        source, stage, priority, assigned_employee_id, created_by, notes)
      values (${customer.id}, ${v.id}, ${models[v.spec.key]!.brandId}, ${models[v.spec.key]!.modelId},
        ${roundTo(v.spec.price * 0.85, 100000)}, ${roundTo(v.spec.price * 1.05, 100000)}, 'within_1_month',
        ${pick(sources)}, 'negotiation', 'high', ${customer.owner}, ${customer.owner}, '[Sample record]')
      returning id`;
    await quiet(() => sql`update public.leads set created_at = ${daysAgo(createdAgo)} where id = ${l.id}`);
    leads.push({ id: l.id, customer, vehicleId: v.id });
  }
  for (let i = 0; i < 26; i++) {
    const customer = customers[ci % customers.length]!;
    ci++;
    const v = rand() > 0.25 ? pick(stockVehicles) : null;
    const lost = i % 6 === 5;
    const stage = lost ? "lost" : stages[i % stages.length]!;
    const createdAgo = between(1, 175);
    const [l] = await sql<{ id: string }[]>`
      insert into public.leads (customer_id, vehicle_id, interest_brand_id, interest_model_id, budget_min, budget_max, purchase_timeline,
        source, stage, priority, assigned_employee_id, lost_reason, lost_notes, created_by, notes)
      values (${customer.id}, ${v?.id ?? null}, ${v ? models[v.spec.key]!.brandId : null}, ${v ? models[v.spec.key]!.modelId : null},
        ${v ? roundTo(v.spec.price * 0.8, 100000) : 8_000_000}, ${v ? roundTo(v.spec.price * 1.02, 100000) : 15_000_000},
        ${pick(["immediate", "within_1_month", "1_3_months", "3_6_months", "exploring"])}, ${pick(sources)}, ${stage},
        ${pick(["low", "medium", "medium", "high", "urgent"])}, ${i % 9 === 8 ? null : customer.owner},
        ${lost ? pick(["price", "bought_elsewhere", "financing", "no_response"]) : null}, ${lost ? "Sample loss note" : null},
        ${customer.owner}, '[Sample record]')
      returning id`;
    await quiet(() => sql`update public.leads set created_at = ${daysAgo(createdAgo)} where id = ${l.id}`);
    leads.push({ id: l.id, customer, vehicleId: v?.id ?? null });
  }
  // Activities & follow-ups
  for (const [idx, l] of leads.entries()) {
    await as(l.customer.ownerUser);
    for (let k = 0; k < between(1, 3); k++) {
      const type = pick(["call", "whatsapp", "call", "meeting", "showroom_visit"]);
      await sql`insert into public.lead_activities (lead_id, customer_id, activity_type, direction, summary, outcome, occurred_at, employee_id)
                values (${l.id}, ${l.customer.id}, ${type}, ${type === "showroom_visit" ? null : "outbound"},
                  ${pick(["Discussed specification and availability", "Shared photos and auction sheet", "Customer visited showroom with family", "Discussed payment schedule", "Followed up on quotation"])},
                  ${pick(["Interested", "Comparing options", "Requested best price", "Will confirm after family discussion"])},
                  ${daysAgo(between(1, 40), between(10, 19))}, ${l.customer.owner})`;
    }
    if (idx >= dealVehicles.length && idx % 3 !== 2) {
      const dueAgo = idx % 4 === 0 ? between(1, 4) : -between(0, 6); // some overdue
      await sql`insert into public.lead_activities (lead_id, customer_id, activity_type, summary, due_at, employee_id)
                values (${l.id}, ${l.customer.id}, 'follow_up', ${pick(["Call back with final price", "Send updated quotation", "Confirm showroom visit", "Share financing options"])},
                  ${daysAgo(dueAgo, between(11, 17))}, ${l.customer.owner})`;
    }
  }
  await as(U.gm);
  await flag();

  // ------------------------------------------------- quotations & sales
  console.log("• Quotations, reservations, sales & payments");
  const fees = [{ label: "Registration & documentation assistance", amount: 185000 }];
  for (const [k, v] of dealVehicles.entries()) {
    const lead = leads[k]!;
    const discount = roundTo(v.spec.price * (k % 3 === 0 ? 0.02 : 0.008), 10000);
    const createdAgo = (v.plan.soldAgo ?? v.plan.reservedAgo ?? 3) + between(3, 9);
    const status = v.plan.final === "reserved" ? "sent" : "accepted";
    const [q] = await sql<{ id: string; total_amount: string }[]>`
      insert into public.quotations (quotation_no, customer_id, lead_id, vehicle_id, employee_id, status, list_price, quoted_price,
        discount_amount, fees, discount_approved, discount_approved_by, valid_until, terms, vehicle_snapshot, sent_at, accepted_at, created_by)
      values (app.next_number('QT'), ${lead.customer.id}, ${lead.id}, ${v.id}, ${lead.customer.owner}, ${status}, ${v.spec.price},
        ${v.spec.price}, ${discount}, ${sql.json(fees)}, true, ${E.sm}, ${dateOnly(daysAgo(createdAgo - 7))},
        (select quotation_terms from public.company_settings where id),
        ${sql.json({ stock_no: v.stock, brand: brandOf(v.spec.key), model: v.spec.key.slice(brandOf(v.spec.key).length + 1), variant: v.spec.variant, model_year: v.spec.year, exterior_color: v.spec.ext })},
        ${daysAgo(createdAgo - 1)}, ${status === "accepted" ? daysAgo(v.plan.soldAgo!) : null}, ${lead.customer.owner})
      returning id, total_amount`;
    await quiet(() => sql`update public.quotations set created_at = ${daysAgo(createdAgo)} where id = ${q.id}`);

    if (v.plan.final === "reserved") continue; // handled below with live workflows

    const soldAt = daysAgo(v.plan.soldAgo!, 15);
    const [res] = await sql<{ id: string }[]>`
      insert into public.reservations (vehicle_id, customer_id, lead_id, quotation_id, employee_id, status, reserved_at, expires_at,
        deposit_amount, deposit_refundable, approved_by, approved_at, closed_at, close_reason, created_by)
      values (${v.id}, ${lead.customer.id}, ${lead.id}, ${q.id}, ${lead.customer.owner}, 'active', ${daysAgo(v.plan.soldAgo! + 4)},
        ${daysAgo(v.plan.soldAgo! - 3)}, ${roundTo(v.spec.price * 0.05, 50000)}, ${k % 2 === 0}, ${E.sm}, ${daysAgo(v.plan.soldAgo! + 4)},
        null, null, ${lead.customer.owner})
      returning id`;
    const depositAmt = roundTo(v.spec.price * 0.05, 50000);
    const [dep] = await sql<{ id: string }[]>`
      insert into public.payments (direction, payment_type, amount, method, reference_no, account_id, paid_on, customer_id, reservation_id)
      values ('in', 'reservation_deposit', ${depositAmt}, 'pay_order', ${"PO-" + between(100000, 999999)}, ${A.bank},
        ${dateOnly(daysAgo(v.plan.soldAgo! + 4))}, ${lead.customer.id}, ${res.id}) returning id`;
    await sql`update public.payments set status = 'confirmed', confirmed_by = ${E.fin}, confirmed_at = ${daysAgo(v.plan.soldAgo! + 3)} where id = ${dep.id}`;

    const dueDate = dateOnly(daysAgo(v.plan.soldAgo! - 7));
    const [sale] = await sql<{ id: string; total_amount: string }[]>`
      insert into public.sales (vehicle_id, customer_id, lead_id, quotation_id, reservation_id, employee_id, sale_date, vehicle_price,
        discount_amount, fees_total, payment_due_date, status, created_by)
      values (${v.id}, ${lead.customer.id}, ${lead.id}, ${q.id}, ${res.id}, ${lead.customer.owner}, ${dateOnly(soldAt)}, ${v.spec.price},
        ${discount}, 185000, ${dueDate}, 'pending_delivery', ${E.sm})
      returning id, total_amount`;
    await sql`update public.reservations set status = 'converted', closed_at = ${soldAt}, close_reason = 'Converted to sale' where id = ${res.id}`;
    await quiet(() => sql`update public.sales set created_at = ${soldAt} where id = ${sale.id}`);

    // Balance payments: fully paid except the LC300 (overdue) and X7 (partially paid, not yet due)
    const total = Number(sale.total_amount);
    const remaining = total - depositAmt;
    const partialOnly = v.plan.final === "sold";
    const instalments = partialOnly ? [roundTo(remaining * (v.spec.key.includes("Land Cruiser") ? 0.55 : 0.7), 100000)] : [roundTo(remaining * 0.6, 100000)];
    if (!partialOnly) instalments.push(remaining - instalments[0]!);
    for (const [j, amt] of instalments.entries()) {
      const paidAgo = Math.max(v.plan.soldAgo! - 2 - j * 4, 0);
      const [p] = await sql<{ id: string }[]>`
        insert into public.payments (direction, payment_type, amount, method, reference_no, account_id, paid_on, customer_id, sale_id)
        values ('in', 'customer_payment', ${amt}, ${pick(["bank_transfer", "pay_order", "cheque"])}, ${"TXN-" + between(100000, 999999)},
          ${A.bank}, ${dateOnly(daysAgo(paidAgo))}, ${lead.customer.id}, ${sale.id}) returning id`;
      await sql`update public.payments set status = 'confirmed', confirmed_by = ${E.fin}, confirmed_at = ${daysAgo(paidAgo)} where id = ${p.id}`;
    }

    await flag();
    await sql`update public.vehicles set status = 'reserved' where id = ${v.id}`;
    await sql`insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_at, changed_by, source, remarks)
              values (${v.id}, 'ready_for_sale', 'reserved', ${daysAgo(v.plan.soldAgo! + 4)}, ${lead.customer.owner}, 'reservation', 'Reserved (sample)')`;
    await sql`update public.vehicles set status = 'sold' where id = ${v.id}`;
    await sql`insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_at, changed_by, source, remarks)
              values (${v.id}, 'reserved', 'sold', ${soldAt}, ${E.sm}, 'sale', 'Sold (sample)')`;
    await sql`update public.leads set stage = 'won' where id = ${lead.id}`;
    await quiet(() => sql`update public.leads set closed_at = ${soldAt} where id = ${lead.id}`);
    if (v.plan.delivered) {
      const delAt = daysAgo(Math.max(v.plan.soldAgo! - 6, 0), 16);
      await sql`insert into public.deliveries (sale_id, delivered_at, delivered_by, inspection_done, vehicle_cleaned, keys_handed, accessories,
                  documents_handed, customer_acknowledged, acknowledged_by_name, created_by)
                values (${sale.id}, ${delAt}, ${E.inv}, true, true, 2, 'Floor mats, first-aid kit, warning triangle',
                  ${["Sales invoice", "Registration documents", "Owner's manual"]}, true, 'Customer (sample)', ${E.inv})`;
      await sql`update public.sales set status = 'delivered' where id = ${sale.id}`;
      await sql`update public.vehicles set status = 'delivered' where id = ${v.id}`;
      await sql`insert into public.vehicle_status_history (vehicle_id, from_status, to_status, changed_at, changed_by, source, remarks)
                values (${v.id}, 'sold', 'delivered', ${delAt}, ${E.inv}, 'delivery', 'Delivered (sample)')`;
      await quiet(() => sql`update public.vehicles set status_changed_at = ${delAt} where id = ${v.id}`);
    } else {
      await quiet(() => sql`update public.vehicles set status_changed_at = ${soldAt} where id = ${v.id}`);
    }
  }

  // ----------------------------------------------------------- expenses
  console.log("• Expenses (six months)");
  for (let month = 0; month < 6; month++) {
    const base = month * 30 + 3;
    const items: [string, string, number][] = [
      ["rent", "Showroom rent (sample)", 1_250_000],
      ["salaries", "Staff salaries (sample)", between(1_550_000, 1_750_000)],
      ["utilities", "Electricity & internet (sample)", between(95_000, 140_000)],
      ["marketing", pick(["Facebook & Instagram campaign", "Showroom event", "Print advertising"]) + " (sample)", between(180_000, 420_000)],
      ["office", "Office supplies & refreshments (sample)", between(35_000, 70_000)],
      ["bank_charges", "LC & bank charges (sample)", between(40_000, 110_000)],
    ];
    for (const [cat, desc, amt] of items) {
      const date = daysAgo(base + between(0, 8));
      const [ex] = await sql<{ id: string }[]>`
        insert into public.expenses (category, description, amount, expense_date, employee_id, created_by)
        values (${cat}, ${desc}, ${amt}, ${dateOnly(date)}, ${E.fin}, ${E.fin}) returning id`;
      await sql`update public.expenses set approved_by = ${E.gm}, approved_at = ${date} where id = ${ex.id}`;
      const [p] = await sql<{ id: string }[]>`
        insert into public.payments (direction, payment_type, amount, method, account_id, paid_on, expense_id)
        values ('out', 'expense_payment', ${amt}, ${cat === "salaries" || cat === "rent" ? "bank_transfer" : "cash"},
          ${cat === "salaries" || cat === "rent" ? A.bank : A.cash}, ${dateOnly(date)}, ${ex.id}) returning id`;
      await sql`update public.payments set status = 'confirmed', confirmed_by = ${E.fin}, confirmed_at = ${date} where id = ${p.id}`;
    }
  }
  // Restore the conservative policy: every expense needs approval above BDT 25,000
  await sql`update public.business_policies set expense_approval_threshold = 25000 where id`;

  // ------------------------------------------- live items for the demo
  await sql`update public.notifications set read_at = now()`;
  console.log("• Live workflow items (approvals, reservations, follow-ups)");
  // 1. Active reservation (LC GR Sport) expiring in ~2 days, deposit confirmed
  const lcgr = vehicles[5]!;
  const lcgrLead = leads[dealVehicles.indexOf(lcgr)]!;
  const [lcgrQ] = await sql<{ id: string }[]>`select id from public.quotations where vehicle_id = ${lcgr.id} limit 1`;
  await as(U.sm);
  const [{ id: resActive }] = await sql<{ id: string }[]>`
    select app.create_reservation(${lcgr.id}, ${lcgrLead.customer.id}, ${lcgrLead.id}, ${lcgrQ.id},
      now() + interval '2 days', 2000000, true, 'Hold pending final payment arrangement (sample)') as id`;
  await quiet(() => sql`update public.reservations set reserved_at = ${daysAgo(5)} where id = ${resActive}`);
  await as(U.fin);
  const [depA] = await sql<{ id: string }[]>`
    insert into public.payments (direction, payment_type, amount, method, reference_no, account_id, paid_on, customer_id, reservation_id)
    values ('in', 'reservation_deposit', 2000000, 'pay_order', 'PO-SAMPLE-1', ${A.bank}, ${dateOnly(daysAgo(5))}, ${lcgrLead.customer.id}, ${resActive})
    returning id`;
  await sql`select app.confirm_payment(${depA.id})`;

  // 2. Reservation by a sales rep awaiting manager approval (LC300 diesel)
  const lc2 = vehicles[23]!;
  const lc2Lead = leads[dealVehicles.indexOf(lc2)]!;
  await as(U.rep);
  await sql`update public.leads set assigned_employee_id = ${E.rep} where id = ${lc2Lead.id}`;
  await sql`select app.create_reservation(${lc2.id}, ${lc2Lead.customer.id}, ${lc2Lead.id}, null, now() + interval '7 days', 2500000, true,
              'Customer requested 7-day hold while arranging funds (sample)')`;

  // 3. Discount above the auto-approve limit, awaiting the sales manager
  const vellfire = vehicles[2]!;
  const repCustomer = customers.find((c) => c.owner === E.rep)!;
  const [repLead] = await sql<{ id: string }[]>`
    insert into public.leads (customer_id, vehicle_id, source, stage, priority, assigned_employee_id, notes)
    values (${repCustomer.id}, ${vellfire.id}, 'walk_in', 'negotiation', 'high', ${E.rep}, '[Sample record] Negotiating on price')
    returning id`;
  const [{ id: qPending }] = await sql<{ id: string }[]>`
    select app.create_quotation(${repCustomer.id}, ${vellfire.id}, ${repLead.id}, ${vellfire.spec.price}, 650000,
      ${sql.json(fees)}, null, null, 'Customer asked for best price including registration (sample)') as id`;
  await sql`select app.submit_quotation(${qPending})`;

  // 4. Expense awaiting approval
  await as(U.proc);
  await sql`insert into public.expenses (category, description, amount, expense_date, vehicle_id, cost_category, partner_id)
            values ('vehicle_cost', ${"Paint correction & ceramic coating — " + vehicles[20]!.stock + " (sample)"}, 145000, current_date,
                    ${vehicles[20]!.id}, 'refurbishment', null)`;

  // 5. Upcoming appointments
  await as(U.rep);
  const apptCustomer = customers.filter((c) => c.owner === E.rep);
  const slots: [number, number, string, string | null][] = [
    [0, 15, "showroom_visit", null], [1, 11, "test_drive", vehicles.find((v) => v.plan.final === "ready_for_sale")!.id], [2, 17, "consultation", null],
  ];
  for (const [k, [dayAhead, hour, type, vehicleId]] of slots.entries()) {
    if (vehicleId) await sql`update public.vehicles set test_drive_allowed = true where id = ${vehicleId}`;
    const start = new Date(Date.now() + dayAhead * 86400_000);
    start.setUTCHours(hour - 6, 0, 0, 0);
    const end = new Date(start.getTime() + 60 * 60_000);
    await sql`insert into public.appointments (appointment_type, customer_id, vehicle_id, employee_id, branch_id, starts_at, ends_at, status, notes)
              values (${type}, ${apptCustomer[k % apptCustomer.length]!.id}, ${vehicleId}, ${E.rep}, ${branch.id}, ${start}, ${end},
                      ${k === 0 ? "confirmed" : "scheduled"}, 'Sample appointment')`;
  }

  await as(null);
  console.log(`  ${vehicles.length} vehicles, ${customers.length} customers, ${leads.length + 1} leads`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
