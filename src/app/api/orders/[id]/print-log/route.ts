import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { labOrders } from "@/db/schema";
import { eq, and, sql } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

/**
 * Catat waktu cetak hasil laboratorium.
 *
 * POST /api/orders/:id/print-log
 * Dipanggil otomatis saat tombol "Cetak Hasil" / "Simpan PDF" pada menu
 * Cetak Hasil diklik. Waktu cetak PERTAMA disimpan pada lab_orders.printed_at
 * dan dipakai sebagai batas akhir perhitungan TAT (dari input hasil sampai
 * klik tombol cetak) pada menu Laporan dan Laporan Parameter.
 * Pencetakan ulang tidak mengubah waktu pertama.
 */
export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const orderId = parseInt(id);
  if (!Number.isFinite(orderId) || orderId <= 0) {
    return NextResponse.json({ error: "Order tidak valid" }, { status: 400 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ success: true, printedAt: new Date().toISOString() });
  }

  try {
    // Multi-tenant guard: hanya order milik tenant sendiri
    const tenantId = await getEffectiveTenantId(user);
    const now = new Date();

    // Simpan hanya cetakan pertama (printed_at belum terisi)
    const [row] = await db
      .update(labOrders)
      .set({ printedAt: now, updatedAt: now })
      .where(
        and(
          eq(labOrders.id, orderId),
          eq(labOrders.tenantId, tenantId),
          sql`${labOrders.printedAt} IS NULL`
        )
      )
      .returning({ id: labOrders.id, printedAt: labOrders.printedAt });

    if (row) {
      return NextResponse.json({ success: true, printedAt: row.printedAt });
    }

    // Sudah pernah dicetak sebelumnya — biarkan nilai pertama tetap tersimpan
    return NextResponse.json({ success: true, printedAt: null, alreadyRecorded: true });
  } catch (error) {
    console.error("Print-log error:", error);
    return NextResponse.json({ error: "Gagal mencatat waktu cetak" }, { status: 500 });
  }
}
