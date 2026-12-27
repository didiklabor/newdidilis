import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { testCatalog } from "@/db/schema";
import { eq, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockTestCatalog } from "@/lib/mock-data";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;

  if (!(await isDbAvailable())) {
    const test = mockTestCatalog.find((t) => t.id === parseInt(id));
    if (!test) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }
    return NextResponse.json({ test });
  }

  try {
    // Multi-tenant: hanya test milik akun login yang dapat diakses
    const tenantId = await getEffectiveTenantId(user);
    const [test] = await db
      .select()
      .from(testCatalog)
      .where(and(eq(testCatalog.id, parseInt(id)), eq(testCatalog.tenantId, tenantId)))
      .limit(1);

    if (!test) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ test });
  } catch (error) {
    console.error("Get test error:", error);
    const test = mockTestCatalog.find((t) => t.id === parseInt(id));
    if (!test) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }
    return NextResponse.json({ test });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user || (user.role !== "admin" && user.role !== "superadmin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const testId = parseInt(id);

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const idx = mockTestCatalog.findIndex((t) => t.id === testId);
    if (idx === -1) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }
    mockTestCatalog[idx] = {
      ...mockTestCatalog[idx],
      code: body.code || mockTestCatalog[idx].code,
      name: body.name || mockTestCatalog[idx].name,
      categoryId: body.categoryId || mockTestCatalog[idx].categoryId,
      sampleType: body.sampleType || mockTestCatalog[idx].sampleType,
      unit: body.unit || mockTestCatalog[idx].unit,
      referenceMin: body.referenceMin || mockTestCatalog[idx].referenceMin,
      referenceMax: body.referenceMax || mockTestCatalog[idx].referenceMax,
      referenceText: body.referenceText || mockTestCatalog[idx].referenceText,
      price: body.price || mockTestCatalog[idx].price,
      turnaroundMinutes:
        body.turnaroundMinutes !== undefined && body.turnaroundMinutes !== null && body.turnaroundMinutes !== ""
          ? Math.max(1, Math.round(Number(body.turnaroundMinutes)))
          : null,
      active: body.active !== false,
    };
    return NextResponse.json({ test: mockTestCatalog[idx] });
  }

  try {
    const body = await request.json();

    // Multi-tenant: hanya test milik akun login yang dapat diubah
    const tenantId = await getEffectiveTenantId(user);

    // TAT in minutes — stored exactly as entered (no 60-minute minimum).
    // Legacy turnaroundHours payloads are converted to minutes for compatibility.
    const rawMinutes = body.turnaroundMinutes;
    let tatMinutes: number | null = null;
    if (rawMinutes !== null && rawMinutes !== undefined && String(rawMinutes).trim() !== "") {
      const parsed = Math.round(Number(rawMinutes));
      if (Number.isFinite(parsed) && parsed > 0) tatMinutes = parsed;
    } else if (body.turnaroundHours) {
      tatMinutes = Math.round(Number(body.turnaroundHours) * 60);
    }

    const [test] = await db
      .update(testCatalog)
      .set({
        code: body.code,
        name: body.name,
        categoryId: body.categoryId || null,
        sampleType: body.sampleType,
        unit: body.unit || null,
        referenceMin: body.referenceMin || null,
        referenceMax: body.referenceMax || null,
        referenceText: body.referenceText || null,
        criticalMin: body.criticalMin || null,
        criticalMax: body.criticalMax || null,
        // TAT nilai kritis (menit) — diinput pada form Tambah/Edit Pemeriksaan
        criticalTatMinutes:
          body.criticalTatMinutes !== null &&
          body.criticalTatMinutes !== undefined &&
          String(body.criticalTatMinutes).trim() !== ""
            ? Math.max(1, Math.round(Number(body.criticalTatMinutes)))
            : null,
        price: body.price || "0",
        turnaroundMinutes: tatMinutes,
        // Legacy column: only fill when minutes map cleanly to whole hours
        turnaroundHours: tatMinutes !== null && tatMinutes % 60 === 0 ? tatMinutes / 60 : null,
        active: body.active !== false,
      })
      .where(and(eq(testCatalog.id, testId), eq(testCatalog.tenantId, tenantId)))
      .returning();

    if (!test) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }

    return NextResponse.json({ test });
  } catch (error) {
    console.error("Update test error:", error);
    return NextResponse.json(
      { error: "Gagal mengupdate pemeriksaan" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthUser();
  if (!user || (user.role !== "admin" && user.role !== "superadmin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const testId = parseInt(id);

  if (!(await isDbAvailable())) {
    const idx = mockTestCatalog.findIndex((t) => t.id === testId);
    if (idx === -1) {
      return NextResponse.json({ error: "Test tidak ditemukan" }, { status: 404 });
    }
    mockTestCatalog.splice(idx, 1);
    return NextResponse.json({ success: true });
  }

  try {
    // Multi-tenant: hanya test milik akun login yang dapat dihapus
    const tenantId = await getEffectiveTenantId(user);
    await db.delete(testCatalog).where(and(eq(testCatalog.id, testId), eq(testCatalog.tenantId, tenantId)));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete test error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus. Mungkin masih ada order yang menggunakan tes ini." },
      { status: 400 }
    );
  }
}
