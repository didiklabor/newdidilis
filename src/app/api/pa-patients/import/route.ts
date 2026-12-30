import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { paPatients } from "@/db/schema";
import { eq, and, inArray, sql } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { resolveImportAccess } from "@/lib/analysis";

/**
 * Import Data Pasien PA — sesuai template hasil export tombol "Export Excel"
 * (Daftar-Pasien-PA-*.xlsx).
 *
 * Aturan:
 *  - Hanya superadmin, atau akun yang diberi hak akses "Akses Import" oleh superadmin
 *    (kolom users.import_access) yang dapat mengakses endpoint ini.
 *  - Data TIDAK MENIMPA pasien yang sudah ada di database: baris dengan No. PA yang
 *    sudah terdaftar (untuk tenant ini) DILEWATKAN, hanya baris baru yang di-INSERT
 *    (ditambahkan pada baris kosong berikutnya) sesuai tabel dan kolom database.
 *  - No. PA kosong pada file akan diisi otomatis (PA-<tahun>-<urut>).
 */

const MAX_ROWS = 5000;

// Header template export → penanganan khusus
const HEADER_NAMA = "nama pasien";

function normalizeKey(key: string): string {
  return String(key).toLowerCase().replace(/\s+/g, " ").trim();
}

/** Baris mentah (hasil sheet_to_json) → objek dengan key template ternormalisasi */
function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row || {})) {
    out[normalizeKey(k)] = v;
  }
  return out;
}

function cleanStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") {
    if (!isFinite(v)) return null;
    // Hindari notasi ilmiah (mis. NIK dari Excel) — pakai representasi desimal penuh
    const s = Number.isInteger(v) ? v.toFixed(0) : String(v);
    return s.trim() || null;
  }
  const s = String(v).trim();
  if (!s || s === "-") return null;
  return s;
}

function mapGender(v: unknown): string | null {
  const s = (cleanStr(v) || "").toUpperCase();
  if (!s) return null;
  if (s === "L" || s === "M" || s === "MALE" || s === "LAKI-LAKI" || s === "LAKI LAKI") return "male";
  if (s === "P" || s === "F" || s === "FEMALE" || s === "PEREMPUAN") return "female";
  return null;
}

function mapMalignant(v: unknown): boolean | null {
  const s = (cleanStr(v) || "").toUpperCase();
  if (!s) return null;
  if (s === "GANAS") return true;
  if (s === "TIDAK GANAS") return false;
  return null;
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Hak akses: superadmin, atau akun yang diberi hak oleh superadmin
  const allowed = await resolveImportAccess(user);
  if (!allowed) {
    return NextResponse.json(
      { error: "Anda tidak memiliki hak akses Import Data. Hubungi superadmin." },
      { status: 403 }
    );
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
  }

  try {
    const body = await request.json();
    const rawRows: Record<string, unknown>[] = Array.isArray(body?.rows) ? body.rows : [];

    if (rawRows.length === 0) {
      return NextResponse.json({ error: "Tidak ada baris data untuk diimport" }, { status: 400 });
    }
    if (rawRows.length > MAX_ROWS) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_ROWS} baris per import (file Anda ${rawRows.length} baris)` },
        { status: 400 }
      );
    }

    // Validasi template: kolom "Nama Pasien" wajib ada pada header file
    const firstKeys = Object.keys(rawRows[0] || {}).map(normalizeKey);
    if (!firstKeys.includes(HEADER_NAMA)) {
      return NextResponse.json(
        { error: "Format file tidak sesuai template export (kolom 'Nama Pasien' tidak ditemukan). Gunakan file hasil tombol Export Excel." },
        { status: 400 }
      );
    }

    const tenantId = await getEffectiveTenantId(user);

    // Normalisasi semua baris (key header template)
    const rows = rawRows.map(normalizeRow);

    // Kumpulkan No. PA yang diisi user (untuk pengecekan duplikat)
    const providedNoPa: string[] = [];
    for (const r of rows) {
      const npa = cleanStr(r["no. pa"]);
      if (npa) providedNoPa.push(npa);
    }

    // No. PA yang sudah ada di database (tenant ini) — TIDAK akan ditimpa
    const existingNoPa = new Set<string>();
    if (providedNoPa.length > 0) {
      const uniq = Array.from(new Set(providedNoPa));
      for (let i = 0; i < uniq.length; i += 500) {
        const chunk = uniq.slice(i, i + 500);
        const found = await db
          .select({ noPa: paPatients.noPa })
          .from(paPatients)
          .where(and(eq(paPatients.tenantId, tenantId), inArray(paPatients.noPa, chunk)));
        found.forEach((f) => f.noPa && existingNoPa.add(f.noPa));
      }
    }

    // Persiapan nomor PA otomatis (untuk baris tanpa No. PA)
    const year = new Date().getFullYear();
    let autoSeq = 0;
    try {
      const maxSeq = await db.execute(sql`
        SELECT COALESCE(MAX(NULLIF(SUBSTRING(no_pa FROM '[0-9]+$'), ''))::int, 0) AS max_no
        FROM pa_patients
        WHERE tenant_id = ${tenantId} AND no_pa LIKE ${`PA-${year}-%`}
      `);
      autoSeq = Number((maxSeq.rows[0] as any)?.max_no || 0);
    } catch {
      autoSeq = 0;
    }
    // Pastikan urutan otomatis melewati No. PA bawaan file yang berpola PA-<tahun>-<urut>
    for (const npa of providedNoPa) {
      const m = npa.match(new RegExp(`^PA-${year}-(\\d+)$`, "i"));
      if (m) autoSeq = Math.max(autoSeq, parseInt(m[1], 10));
    }

    // Duplikat di dalam file: No. PA sama muncul lebih dari sekali → hanya baris pertama diinsert
    const seenInFile = new Set<string>();

    const values: (typeof paPatients.$inferInsert)[] = [];
    const errors: { row: number; reason: string }[] = [];
    const skippedDuplicates: string[] = [];
    let imported = 0;
    let skipped = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const rowNo = i + 2; // +2: baris 1 = header di file Excel

      // Lewati baris yang benar-benar kosong
      const hasAnyValue = Object.values(r).some((v) => cleanStr(v) !== null);
      if (!hasAnyValue) continue;

      const name = cleanStr(r[HEADER_NAMA]);
      if (!name) {
        errors.push({ row: rowNo, reason: "Nama Pasien kosong" });
        continue;
      }

      let noPa = cleanStr(r["no. pa"]);
      if (noPa) {
        if (seenInFile.has(noPa)) {
          skipped++;
          skippedDuplicates.push(noPa);
          continue;
        }
        if (existingNoPa.has(noPa)) {
          // Tidak menimpa data yang sudah ada — baris dilewati
          skipped++;
          skippedDuplicates.push(noPa);
          continue;
        }
        seenInFile.add(noPa);
      } else {
        // Nomor PA otomatis: PA-<tahun>-<urut>
        autoSeq += 1;
        noPa = `PA-${year}-${String(autoSeq).padStart(4, "0")}`;
        seenInFile.add(noPa);
      }

      values.push({
        noRm: cleanStr(r["no. rm"]),
        noPa,
        name,
        dateOfBirth: cleanStr(r["tgl lahir"]),
        age: cleanStr(r["umur"]),
        gender: mapGender(r["jk"]),
        address: cleanStr(r["alamat"]),
        asalRuangan: cleanStr(r["asal ruangan"]),
        birthPlace: cleanStr(r["tempat lahir"]),
        nik: cleanStr(r["nik"]),
        phone: cleanStr(r["telepon"]) || cleanStr(r["no. hp"]),
        sampleLocation: cleanStr(r["lokasi jaringan/sampel"]),
        malignant: mapMalignant(r["sifat tumor"]),
        receiveDate: cleanStr(r["tgl terima"]),
        reportDate: cleanStr(r["tgl jawab"]),
        referralSource: cleanStr(r["asal pasien (rujukan)"]),
        paymentStatus: cleanStr(r["status pembayaran"]),
        doctorName: cleanStr(r["dokter pengirim"]),
        examinationType: cleanStr(r["jenis pemeriksaan"]),
        diagnosis: cleanStr(r["diagnosis"]),
        makroskopis: cleanStr(r["makroskopis"]),
        mikroskopis: cleanStr(r["mikroskopis"]),
        kesan: cleanStr(r["kesan"]),
        saran: cleanStr(r["saran"]),
        catatan: cleanStr(r["catatan"]),
        topografi: cleanStr(r["topografi"]),
        morfologi: cleanStr(r["morfologi"]),
        tenantId,
        createdBy: user.viewAsUserId || user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    if (values.length > 0) {
      // INSERT baris baru saja — tidak ada UPDATE, data lama tidak tersentuh
      const inserted = await db.insert(paPatients).values(values).returning({ id: paPatients.id });
      imported = inserted.length;
    }

    return NextResponse.json({
      imported,
      skipped,
      failed: errors.length,
      total: rawRows.length,
      errors,
      skippedNoPa: Array.from(new Set(skippedDuplicates)).slice(0, 50),
    });
  } catch (error: any) {
    console.error("Import PA patients error:", error);
    return NextResponse.json(
      { error: error?.message || "Gagal mengimport data pasien" },
      { status: 500 }
    );
  }
}
