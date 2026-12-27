import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { paPatients } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
  }

  try {
    const { id } = await params;
    const tenantId = await getEffectiveTenantId(user);

    const [paPatient] = await db
      .select()
      .from(paPatients)
      .where(and(eq(paPatients.id, parseInt(id)), eq(paPatients.tenantId, tenantId)))
      .limit(1);

    if (!paPatient) {
      return NextResponse.json({ error: "Data pasien PA tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ paPatient });
  } catch (error) {
    console.error("Get PA patient error:", error);
    return NextResponse.json({ error: "Gagal mengambil data pasien PA" }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();

    if (!(await isDbAvailable())) {
      return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
    }

    const tenantId = await getEffectiveTenantId(user);

    // Multi-tenant guard
    const owned = await db
      .select({ id: paPatients.id })
      .from(paPatients)
      .where(and(eq(paPatients.id, parseInt(id)), eq(paPatients.tenantId, tenantId)))
      .limit(1);
    if (owned.length === 0) {
      return NextResponse.json({ error: "Data pasien PA tidak ditemukan" }, { status: 404 });
    }

    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    const fields = [
      "noRm",
      "noPa",
      "name",
      "dateOfBirth",
      "age",
      "gender",
      "asalRuangan",
      "birthPlace",
      "nik",
      "phone",
      "sampleLocation",
      "receiveDate",
      "reportDate",
      "referralSource",
      "paymentStatus",
      "examinationType",
      "diagnosis",
      "makroskopis",
      "mikroskopis",
      "kesan",
      "saran",
      "catatan",
      "topografi",
      "morfologi",
      "selectedTemplates",
    ];
    for (const f of fields) {
      if (body[f] !== undefined) updateData[f] = body[f] === "" ? null : body[f];
    }
    if (body.address !== undefined) updateData.address = body.address?.trim() || null;
    if (body.malignant !== undefined) {
      updateData.malignant = typeof body.malignant === "boolean" ? body.malignant : null;
    }
    if (body.doctorId !== undefined) {
      updateData.doctorId = body.doctorId ? parseInt(String(body.doctorId)) : null;
    }
    if (body.doctorName !== undefined) updateData.doctorName = body.doctorName?.trim() || null;

    const [updated] = await db
      .update(paPatients)
      .set(updateData)
      .where(and(eq(paPatients.id, parseInt(id)), eq(paPatients.tenantId, tenantId)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Data pasien PA tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ paPatient: updated });
  } catch (error) {
    console.error("Update PA patient error:", error);
    return NextResponse.json({ error: "Gagal mengupdate data pasien PA" }, { status: 500 });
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

  try {
    const { id } = await params;

    if (!(await isDbAvailable())) {
      return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
    }

    const tenantId = await getEffectiveTenantId(user);
    const deleted = await db
      .delete(paPatients)
      .where(and(eq(paPatients.id, parseInt(id)), eq(paPatients.tenantId, tenantId)))
      .returning({ id: paPatients.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: "Data pasien PA tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete PA patient error:", error);
    return NextResponse.json({ error: "Gagal menghapus data pasien PA" }, { status: 500 });
  }
}
