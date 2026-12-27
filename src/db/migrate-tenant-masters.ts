/**
 * Migrasi multi-tenant untuk master data: Katalog Tes (test_catalog), Kategori
 * (test_categories), Paket Pemeriksaan (test_packages), dan Kop Surat
 * (letterhead_settings) + kolom alamat_surat pada app_settings.
 *
 * Idempotent: aman dijalankan berulang kali.
 *
 * Backfill: baris master data lama (global) dimiliki tenant 4 — akun
 * M.Didik Wahyudi (RSUD Ogan Komering Ulu Timur), sesuai kepemilikan data
 * pasien/pasien PA/kop surat yang ada. Bisa dioverride dengan env
 * MASTER_TENANT_ID. Baris yang sudah punya tenant_id tidak diubah.
 *
 * Jalankan: npx tsx src/db/migrate-tenant-masters.ts
 */
import { Client } from "pg";
import * as dotenv from "dotenv";
import * as path from "path";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

// Tenant pemilik data master lama (lihat komentar di atas)
const MASTER_TENANT_ID = Number(process.env.MASTER_TENANT_ID || 4);

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tidak tersedia (.env.local / .env)");
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();
  console.log("Terhubung ke database.");

  // 1. Kolom tenant_id pada master data
  await client.query(`ALTER TABLE test_categories     ADD COLUMN IF NOT EXISTS tenant_id integer`);
  await client.query(`ALTER TABLE test_catalog        ADD COLUMN IF NOT EXISTS tenant_id integer`);
  await client.query(`ALTER TABLE test_packages       ADD COLUMN IF NOT EXISTS tenant_id integer`);
  await client.query(`ALTER TABLE letterhead_settings ADD COLUMN IF NOT EXISTS tenant_id integer`);

  // 2. Kolom alamat_surat pada app_settings (Pengaturan)
  await client.query(`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS alamat_surat varchar(255)`);

  // 3. Backfill tenant_id baris lama (hanya baris yang masih NULL)
  const backfillTarget = Number.isFinite(MASTER_TENANT_ID) ? MASTER_TENANT_ID : 4;
  console.log("Backfill tenant_id master data ke tenant:", backfillTarget);
  await client.query(`UPDATE test_categories     SET tenant_id = $1 WHERE tenant_id IS NULL`, [backfillTarget]);
  await client.query(`UPDATE test_catalog        SET tenant_id = $1 WHERE tenant_id IS NULL`, [backfillTarget]);
  await client.query(`UPDATE test_packages       SET tenant_id = $1 WHERE tenant_id IS NULL`, [backfillTarget]);
  await client.query(`UPDATE letterhead_settings SET tenant_id = $1 WHERE tenant_id IS NULL`, [backfillTarget]);

  // 4. Unik kode per-tenant (menggantikan unik global pada kolom code)
  await client.query(`ALTER TABLE test_catalog  DROP CONSTRAINT IF EXISTS test_catalog_code_unique`);
  await client.query(`ALTER TABLE test_packages DROP CONSTRAINT IF EXISTS test_packages_code_unique`);
  await client.query(`DROP INDEX IF EXISTS test_catalog_code_key`);
  await client.query(`DROP INDEX IF EXISTS test_packages_code_key`);
  await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_test_catalog_tenant_code  ON test_catalog(tenant_id, code)`);
  await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_test_packages_tenant_code ON test_packages(tenant_id, code)`);

  // 5. Index tenant
  await client.query(`CREATE INDEX IF NOT EXISTS idx_test_categories_tenant_id     ON test_categories(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_test_catalog_tenant_id        ON test_catalog(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_test_packages_tenant_id       ON test_packages(tenant_id)`);
  await client.query(`CREATE INDEX IF NOT EXISTS idx_letterhead_settings_tenant_id ON letterhead_settings(tenant_id)`);

  console.log("Migrasi multi-tenant master data selesai (test_catalog, test_categories, test_packages, letterhead_settings) + alamat_surat app_settings.");
  await client.end();
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
