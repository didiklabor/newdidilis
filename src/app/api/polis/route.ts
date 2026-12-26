import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { polis } from "@/db/schema";
import { eq, and, ilike } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

// Master data Poli — tampil di semua pilihan/input Poli (Asal Ruangan, Ruang/Unit, dll)
export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ polis: [] });
  }

  try {
    const tenantId = await getEffectiveTenantId(user);
    const data = await db
      .select()
      .from(polis)
      .where(eq(polis.tenantId, tenantId))
      .orderBy(polis.name);
    return NextResponse.json({ polis: data });
  } catch (error) {
    console.error("Get polis error:", error);
    return NextResponse.json({ polis: [] });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { name, description } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Nama poli wajib diisi" }, { status: 400 });
    }

    if (!(await isDbAvailable())) {
      return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
    }

    const tenantId = await getEffectiveTenantId(user);
    const trimmed = name.trim();

    const existing = await db
      .select({ id: polis.id })
      .from(polis)
      .where(and(eq(polis.tenantId, tenantId), ilike(polis.name, trimmed)))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ error: `Poli "${trimmed}" sudah terdaftar` }, { status: 409 });
    }

    const [created] = await db
      .insert(polis)
      .values({ name: trimmed, description: description?.trim() || null, tenantId })
      .returning();

    return NextResponse.json({ poli: created }, { status: 201 });
  } catch (error) {
    console.error("Create poli error:", error);
    return NextResponse.json({ error: "Gagal menambah poli" }, { status: 500 });
  }
}
