/**
 * Migrasi fitur Nilai Kritis + Alamat Surat Kop Surat + Laporan Nilai Kritis.
 *
 * Idempotent: aman dijalankan berulang kali. TIDAK mengubah/menghapus data lain.
 *  - test_catalog.critical_min / critical_max  : batas nilai kritis per tes (Katalog Tes)
 *  - letterhead_settings.alamat_surat          : Alamat Surat per tenant (menu Kop Surat)
 *  - tabel critical_value_reports              : pencatatan Laporan Nilai Kritis
 *
 * Catatan: aplikasi juga menjalankan bootstrap yang sama secara otomatis saat
 * start (src/db/ensure-schema.ts), sehingga migrasi ini opsional.
 *
 * Jalankan: npx tsx src/db/migrate-critical-values.ts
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

  // 1. Batas nilai kritis pada katalog tes
  await client.query(`ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS critical_min numeric`);
  await client.query(`ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS critical_max numeric`);

  // 2. Alamat Surat pada kop surat (per tenant)
  await client.query(`ALTER TABLE letterhead_settings ADD COLUMN IF NOT EXISTS alamat_surat varchar(255)`);

  // 3. Tabel Laporan Nilai Kritis
  await client.query(`
    CREATE TABLE IF NOT EXISTS critical_value_reports (
      id serial PRIMARY KEY,
      order_id integer,
      order_no varchar(50),
      no_lab varchar(50),
      patient_id integer,
      patient_name varchar(255),
      patient_mrn varchar(50),
      parameter varchar(255) NOT NULL,
      nilai varchar(100) NOT NULL,
      satuan varchar(50),
      jenis varchar(20),
      pelapor varchar(255) NOT NULL,
      penerima varchar(255) NOT NULL,
      jam_lapor timestamp DEFAULT now() NOT NULL,
      tenant_id integer,
      reported_by integer,
      created_at timestamp DEFAULT now() NOT NULL
    )
  `);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_critical_reports_tenant_id ON critical_value_reports(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_critical_reports_order_id ON critical_value_reports(order_id)`);

  console.log("Migrasi selesai: critical_min/critical_max (test_catalog), alamat_surat (letterhead_settings), tabel critical_value_reports.");
  await client.end();
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
