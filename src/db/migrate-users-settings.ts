/**
 * Migrasi: fitur persetujuan akun, nama lengkap & gelar, dan pengaturan aplikasi.
 * 1. Pastikan kolom users.approved tersedia (default TRUE agar user lama tetap bisa login).
 * 2. Tambah kolom users.full_name_title (varchar 255).
 * 3. Buat tabel app_settings (dokter PJ klinik & PA, auto logout menit, warna/ukuran/ketebalan font sidebar).
 * URL database diambil dari drizzle.config.json (Neon).
 */
import { Client } from "pg";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const cfgPath = path.resolve(process.cwd(), "drizzle.config.json");
  const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
  const url: string = cfg?.dbCredentials?.url;
  if (!url) {
    console.error("URL database tidak ditemukan di drizzle.config.json");
    process.exit(1);
  }

  const client = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  console.log("Terhubung ke database");

  // 1. Kolom approved (idempotent) — user lama otomatis dianggap disetujui
  await client.query(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT TRUE`
  );
  console.log("OK : kolom users.approved tersedia (default TRUE)");

  // 2. Kolom nama lengkap dan gelar
  await client.query(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS full_name_title VARCHAR(255)`
  );
  console.log("OK : kolom users.full_name_title tersedia");

  // 3. Tabel pengaturan aplikasi
  await client.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      id SERIAL PRIMARY KEY,
      dokter_pj_klinik VARCHAR(255),
      dokter_pj_pa VARCHAR(255),
      auto_logout_minutes INTEGER,
      sidebar_color VARCHAR(20),
      sidebar_font_size INTEGER,
      sidebar_font_weight VARCHAR(20),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  console.log("OK : tabel app_settings tersedia");

  // Info ringkas
  const users = await client.query(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE approved)::int AS approved_count FROM users`
  );
  console.log(`Info: ${users.rows[0].total} user total, ${users.rows[0].approved_count} disetujui`);

  await client.end();
  console.log("Migrasi selesai");
}

main().catch((err) => {
  console.error("Migrasi gagal:", err);
  process.exit(1);
});
