import { Client } from "pg";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tidak tersedia di .env");
    process.exit(1);
  }
  const client = new Client({
    connectionString: url,
    ssl: url.includes("supabase") ? { rejectUnauthorized: false } : undefined,
  });
  await client.connect();

  // 1. Add turnaround_minutes column (idempotent)
  await client.query(
    `ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS turnaround_minutes INTEGER`
  );
  console.log("OK : kolom test_catalog.turnaround_minutes tersedia");

  // 2. Backfill from legacy turnaround_hours (hours -> minutes)
  const backfill = await client.query(
    `UPDATE test_catalog
     SET turnaround_minutes = turnaround_hours * 60
     WHERE turnaround_minutes IS NULL AND turnaround_hours IS NOT NULL`
  );
  console.log(`OK : backfill ${backfill.rowCount ?? 0} baris dari turnaround_hours (x60 menit)`);

  // 3. Verify
  const check = await client.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(turnaround_minutes)::int AS with_minutes
     FROM test_catalog`
  );
  console.log(
    `INFO : total=${check.rows[0].total}, dengan turnaround_minutes=${check.rows[0].with_minutes}`
  );

  await client.end();
  console.log("Selesai.");
}

main().catch((err) => {
  console.error("Migration failed:", err);
  process.exit(1);
});
