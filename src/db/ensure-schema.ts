/**
 * Bootstrap skema runtime (idempoten) — dijalankan otomatis sekali per instance
 * server pada saat database pertama kali tersedia.
 *
 * Tujuan: menjamin kolom/tabel baru tersedia di database produksi (Neon) tanpa
 * perlu migrasi manual. Semua statement bersifat IF NOT EXISTS sehingga aman
 * dijalankan berulang dan tidak pernah mengubah/menghapus data yang sudah ada.
 *
 * Mencakup:
 *  - test_catalog.critical_min / critical_max      (Nilai Kritis Katalog Tes)
 *  - test_catalog.critical_tat_minutes             (TAT nilai kritis, menit)
 *  - lab_orders.printed_at                         (waktu cetak pertama — dasar TAT)
 *  - letterhead_settings.alamat_surat              (Alamat Surat menu Kop Surat)
 *  - users.import_access                           (hak akses tombol Import Data)
 *  - tabel critical_value_reports                  (Laporan Nilai Kritis)
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type * as schema from "./schema";

type AppDatabase = NodePgDatabase<typeof schema>;

interface GlobalEnsSchemaState {
  schemaEnsured?: Promise<boolean> | null;
}

const globalForEnsureSchema = globalThis as unknown as {
  __lis_ensure_schema_state?: GlobalEnsSchemaState;
};

const state =
  globalForEnsureSchema.__lis_ensure_schema_state ?? {};
globalForEnsureSchema.__lis_ensure_schema_state = state;

async function runEnsure(db: AppDatabase): Promise<boolean> {
  // 1. Nilai kritis pada katalog tes
  await db.execute(sql`ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS critical_min numeric`);
  await db.execute(sql`ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS critical_max numeric`);
  // 1b. TAT nilai kritis (menit) pada katalog tes
  await db.execute(sql`ALTER TABLE test_catalog ADD COLUMN IF NOT EXISTS critical_tat_minutes integer`);

  // 1c. Waktu cetak pertama pada order (dasar perhitungan TAT laporan)
  await db.execute(sql`ALTER TABLE lab_orders ADD COLUMN IF NOT EXISTS printed_at timestamp`);

  // 2. Alamat Surat pada kop surat (per tenant, menu Kop Surat)
  await db.execute(sql`ALTER TABLE letterhead_settings ADD COLUMN IF NOT EXISTS alamat_surat varchar(255)`);

  // 2b. Hak akses Import Data pada users (diberikan superadmin via menu Users)
  await db.execute(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS import_access boolean NOT NULL DEFAULT false`);

  // 3. Tabel Laporan Nilai Kritis
  await db.execute(sql`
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
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_critical_reports_tenant_id ON critical_value_reports(tenant_id)`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS idx_critical_reports_order_id ON critical_value_reports(order_id)`);

  return true;
}

/**
 * Pastikan skema terbaru tersedia. Dipanggil dari src/db/index.ts pada saat
 * koneksi database berhasil. Hasilnya di-cache: hanya dijalankan sekali per
 * instance server (kegagalan tidak di-cache agar bisa dicoba lagi).
 */
export function ensureAppSchema(db: AppDatabase): Promise<boolean> {
  if (!state.schemaEnsured) {
    state.schemaEnsured = runEnsure(db).catch((err) => {
      console.warn("⚠️ ensure-schema gagal (fitur baru mungkin belum tersedia):", (err as Error).message);
      state.schemaEnsured = null;
      return false;
    });
  }
  return state.schemaEnsured;
}
