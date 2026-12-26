import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { doctors, patients, labOrders } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockDoctors } from "@/lib/mock-data";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const idx = mockDoctors.findIndex((d) => d.id === parseInt(id));
    if (idx === -1) {
      return NextResponse.json({ error: "Dokter tidak ditemukan" }, { status: 404 });
    }
    mockDoctors[idx] = { ...mockDoctors[idx], ...body };
    return NextResponse.json({ doctor: mockDoctors[idx] });
  }

  try {
    const body = await request.json();

    // Multi-tenant guard: pastikan dokter milik tenant sendiri sebelum update
    const tenantId = await getEffectiveTenantId(user);
    const [doctor] = await db
      .update(doctors)
      .set(body)
      .where(and(eq(doctors.id, parseInt(id)), eq(doctors.tenantId, tenantId)))
      .returning();

    if (!doctor) {
      return NextResponse.json({ error: "Dokter tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ doctor });
  } catch (error) {
    console.error("Update doctor error:", error);
    return NextResponse.json(
      { error: "Gagal mengupdate dokter" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  if (!(await isDbAvailable())) {
    const idx = mockDoctors.findIndex((d) => d.id === parseInt(id));
    if (idx === -1) {
      return NextResponse.json({ error: "Dokter tidak ditemukan" }, { status: 404 });
    }
    mockDoctors.splice(idx, 1);
    return NextResponse.json({ success: true });
  }

  try {
    const docId = parseInt(id);
    const tenantId = await getEffectiveTenantId(user);

    // Multi-tenant guard: hanya dokter milik tenant sendiri yang bisa dihapus
    const owned = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.id, docId), eq(doctors.tenantId, tenantId)))
      .limit(1);
    if (owned.length === 0) {
      return NextResponse.json({ error: "Dokter tidak ditemukan" }, { status: 404 });
    }

    // Lepas referensi di pasien & order agar FK tidak menggagalkan hapus,
    // lalu hapus dokternya. Data pasien/order tidak ikut terhapus.
    await db.update(patients).set({ doctorId: null }).where(eq(patients.doctorId, docId));
    await db.update(labOrders).set({ doctorId: null }).where(eq(labOrders.doctorId, docId));
    await db.delete(doctors).where(and(eq(doctors.id, docId), eq(doctors.tenantId, tenantId)));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete doctor error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus dokter" },
      { status: 500 }
    );
  }
}
