import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { polis } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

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
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (body.name !== undefined) {
      if (!body.name?.trim()) {
        return NextResponse.json({ error: "Nama poli wajib diisi" }, { status: 400 });
      }
      updateData.name = body.name.trim();
    }
    if (body.description !== undefined) updateData.description = body.description?.trim() || null;
    if (body.active !== undefined) updateData.active = !!body.active;

    const [updated] = await db
      .update(polis)
      .set(updateData)
      .where(and(eq(polis.id, parseInt(id)), eq(polis.tenantId, tenantId)))
      .returning();

    if (!updated) {
      return NextResponse.json({ error: "Poli tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ poli: updated });
  } catch (error) {
    console.error("Update poli error:", error);
    return NextResponse.json({ error: "Gagal mengupdate poli" }, { status: 500 });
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
      .delete(polis)
      .where(and(eq(polis.id, parseInt(id)), eq(polis.tenantId, tenantId)))
      .returning({ id: polis.id });

    if (deleted.length === 0) {
      return NextResponse.json({ error: "Poli tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete poli error:", error);
    return NextResponse.json({ error: "Gagal menghapus poli" }, { status: 500 });
  }
}
