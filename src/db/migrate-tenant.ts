/**
 * Migrasi multi-tenant + master data Poli / Status Pembayaran + Pasien PA.
 * Idempotent: aman dijalankan berulang kali.
 *
 * Jalankan: npx tsx src/db/migrate-tenant.ts
 */
import { Client } from "pg";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tidak tersedia (.env.local / .env)");
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  console.log("Terhubung ke database.");

  // 1. Kolom tenant_id untuk data lama
  await client.query(`ALTER TABLE patients  ADD COLUMN IF NOT EXISTS tenant_id integer`);
  await client.query(`ALTER TABLE lab_orders ADD COLUMN IF NOT EXISTS tenant_id integer`);
  await client.query(`ALTER TABLE doctors   ADD COLUMN IF NOT EXISTS tenant_id integer`);

  // 2. Backfill tenant_id (root = superadmin pertama; baris dengan created_by memakai created_by)
  const rootRes = await client.query(
    `SELECT COALESCE(MIN(id), 1)::int AS id FROM users WHERE role = 'superadmin'`
  );
  const rootId = rootRes.rows[0]?.id ?? 1;
  console.log("Tenant root untuk data lama:", rootId);

  await client.query(
    `UPDATE patients SET tenant_id = COALESCE(created_by, $1) WHERE tenant_id IS NULL`,
    [rootId]
  );
  await client.query(
    `UPDATE lab_orders SET tenant_id = COALESCE(created_by, $1) WHERE tenant_id IS NULL`,
    [rootId]
  );
  await client.query(
    `UPDATE doctors SET tenant_id = $1 WHERE tenant_id IS NULL`,
    [rootId]
  );

  // 3. Index tenant
  await client.query(`CREATE INDEX IF NOT EXISTS idx_patients_tenant_id   ON patients(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_lab_orders_tenant_id ON lab_orders(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_doctors_tenant_id    ON doctors(tenant_id)`);

  // 4. Tabel master Poli
  await client.query(`
    CREATE TABLE IF NOT EXISTS polis (
      id serial PRIMARY KEY,
      name varchar(255) NOT NULL,
      description text,
      active boolean NOT NULL DEFAULT true,
      tenant_id integer,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_polis_tenant_id ON polis(tenant_id)`);

  // 5. Tabel master Status Pembayaran
  await client.query(`
    CREATE TABLE IF NOT EXISTS payment_statuses (
      id serial PRIMARY KEY,
      name varchar(255) NOT NULL,
      description text,
      active boolean NOT NULL DEFAULT true,
      tenant_id integer,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_payment_statuses_tenant_id ON payment_statuses(tenant_id)`);

  // 6. Tabel Pasien Patologi Anatomik (PA)
  await client.query(`
    CREATE TABLE IF NOT EXISTS pa_patients (
      id serial PRIMARY KEY,
      no_rm varchar(50),
      no_pa varchar(50),
      name varchar(255) NOT NULL,
      date_of_birth varchar(10),
      age varchar(50),
      gender varchar(20),
      address text,
      asal_ruangan varchar(255),
      birth_place varchar(255),
      nik varchar(30),
      phone varchar(50),
      sample_location varchar(255),
      malignant boolean,
      receive_date varchar(10),
      report_date varchar(10),
      referral_source varchar(255),
      payment_status varchar(255),
      doctor_id integer,
      doctor_name varchar(255),
      examination_type varchar(255),
      diagnosis text,
      tenant_id integer,
      created_by integer,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )
  `);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_pa_patients_tenant_id  ON pa_patients(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_pa_patients_no_pa      ON pa_patients(no_pa)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_pa_patients_no_rm      ON pa_patients(no_rm)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_pa_patients_created_at ON pa_patients(created_at)`);

  console.log("Migrasi multi-tenant selesai (patients, lab_orders, doctors, polis, payment_statuses, pa_patients).");
  await client.end();
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
