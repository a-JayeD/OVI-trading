// Dev helper: run SQL as a given auth user (RLS applies).
import postgres from "postgres";
const [email, query] = process.argv.slice(2);
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const [u] = await sql`select id from auth.users where email = ${email}`;
const rows = await sql.begin(async (tx) => {
  await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: u.id, role: "authenticated" })}, true), set_config('role', 'authenticated', true)`;
  return tx.unsafe(query);
});
console.log(JSON.stringify(rows, null, 1));
await sql.end();
