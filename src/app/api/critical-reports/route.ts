import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { criticalValueReports, labOrders, patients } from "@/db/schema";
import { eq, and, desc } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

/**
 * Laporan Nilai Kritis.
 *
 * POST : catat laporan nilai kritis (muncul otomatis pada menu Input Hasil ketika
 *        nilai parameter berada di luar batas nilai kritis Katalog Tes).
 *        jam_lapor dicatat otomatis oleh sistem saat tombol Simpan diklik.
 * GET  : daftar laporan nilai kritis milik akun login (terbaru dulu).
 */

interface CriticalReportInput {
  parameter: string;
  nilai: string;
  satuan?: string | null;
  jenis?: string | null; // "tinggi" | "rendah"
  pelapor: string;
  penerima: string;
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const orderId = Number(body?.orderId);
  const reports = Array.isArray(body?.reports) ? body.reports : [];

  if (!Number.isFinite(orderId) || orderId <= 0) {
    return NextResponse.json({ error: "Order tidak valid" }, { status: 400 });
  }
  if (reports.length === 0) {
    return NextResponse.json({ error: "Laporan nilai kritis tidak boleh kosong" }, { status: 400 });
  }

  // Validasi tiap baris: parameter, nilai, pelapor, penerima wajib terisi
  const clean = (v: unknown, max: number): string | null => {
    if (typeof v !== "string") return null;
    const t = v.trim();
    return t ? t.slice(0, max) : null;
  };

  const rows: Array<{
    parameter: string;
    nilai: string;
    satuan: string | null;
    jenis: string | null;
    pelapor: string;
    penerima: string;
  }> = [];

  for (const r of reports as CriticalReportInput[]) {
    const parameter = clean(r?.parameter, 255);
    const nilai = clean(r?.nilai, 100);
    const pelapor = clean(r?.pelapor, 255);
    const penerima = clean(r?.penerima, 255);
    if (!parameter || !nilai || !pelapor || !penerima) {
      return NextResponse.json(
        { error: "Parameter, Nilai, Pelapor, dan Penerima wajib diisi pada setiap baris laporan" },
        { status: 400 }
      );
    }
    const jenis = r?.jenis === "tinggi" || r?.jenis === "rendah" ? r.jenis : null;
    rows.push({
      parameter,
      nilai,
      satuan: clean(r?.satuan, 50),
      jenis,
      pelapor,
      penerima,
    });
  }

  // Tenant: pastikan order milik akun login (multi-tenant)
  const tenantId = await getEffectiveTenantId(user);

  try {
    if (await isDbAvailable()) {
      const [order] = await db
        .select({
          orderNo: labOrders.orderNo,
          noLab: labOrders.noLab,
          patientId: patients.id,
          patientName: patients.name,
          patientMrn: patients.medicalRecordNo,
        })
        .from(labOrders)
        .innerJoin(patients, eq(labOrders.patientId, patients.id))
        .where(and(eq(labOrders.id, orderId), eq(labOrders.tenantId, tenantId)))
        .limit(1);

      if (!order) {
        return NextResponse.json({ error: "Order tidak ditemukan" }, { status: 404 });
      }

      // jam_lapor dicatat otomatis oleh sistem pada saat tombol Simpan diklik
      const jamLapor = new Date();
      await db.insert(criticalValueReports).values(
        rows.map((r) => ({
          orderId,
          orderNo: order.orderNo,
          noLab: order.noLab,
          patientId: order.patientId,
          patientName: order.patientName,
          patientMrn: order.patientMrn,
          parameter: r.parameter,
          nilai: r.nilai,
          satuan: r.satuan,
          jenis: r.jenis,
          pelapor: r.pelapor,
          penerima: r.penerima,
          jamLapor,
          tenantId,
          reportedBy: user.id,
        }))
      );

      return NextResponse.json({ success: true, saved: rows.length, jamLapor });
    }

    // Mock mode: tidak ada penyimpanan persisten
    return NextResponse.json({ success: true, saved: rows.length, jamLapor: new Date().toISOString() });
  } catch (error) {
    console.error("Save critical value report error:", error);
    return NextResponse.json(
      { error: "Gagal menyimpan laporan nilai kritis" },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ reports: [] });
  }

  try {
    // Multi-tenant: hanya laporan milik akun login (dan sub-akunnya)
    const tenantId = await getEffectiveTenantId(user);

    // Filter opsional ?orderId=<id> — dipakai menu Cetak Hasil untuk menampilkan
    // Laporan Nilai Kritis pada print out / PDF hasil laboratorium.
    const orderIdParam = request.nextUrl.searchParams.get("orderId");
    const orderIdFilter =
      orderIdParam && Number.isFinite(parseInt(orderIdParam)) ? parseInt(orderIdParam) : null;

    const conditions = [
      eq(criticalValueReports.tenantId, tenantId),
      ...(orderIdFilter !== null ? [eq(criticalValueReports.orderId, orderIdFilter)] : []),
    ];

    const reports = await db
      .select()
      .from(criticalValueReports)
      .where(and(...conditions))
      .orderBy(desc(criticalValueReports.jamLapor))
      .limit(orderIdFilter !== null ? 100 : 200);

    return NextResponse.json({ reports });
  } catch (error) {
    console.error("Get critical value reports error:", error);
    return NextResponse.json({ reports: [] });
  }
}
