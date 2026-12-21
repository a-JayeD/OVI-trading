// Dev helper: run one SQL query against DATABASE_URL and print rows as JSON.
import postgres from "postgres";
const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
const rows = await sql.unsafe(process.argv[2]);
console.log(JSON.stringify(rows));
await sql.end();
