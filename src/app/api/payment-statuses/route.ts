import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { paymentStatuses } from "@/db/schema";
import { eq, and, ilike } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

// Master data Status Pembayaran — tampil di semua pilihan/input status pembayaran
export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ paymentStatuses: [] });
  }

  try {
    const tenantId = await getEffectiveTenantId(user);
    const data = await db
      .select()
      .from(paymentStatuses)
      .where(eq(paymentStatuses.tenantId, tenantId))
      .orderBy(paymentStatuses.name);
    return NextResponse.json({ paymentStatuses: data });
  } catch (error) {
    console.error("Get payment statuses error:", error);
    return NextResponse.json({ paymentStatuses: [] });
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
      return NextResponse.json({ error: "Nama status pembayaran wajib diisi" }, { status: 400 });
    }

    if (!(await isDbAvailable())) {
      return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
    }

    const tenantId = await getEffectiveTenantId(user);
    const trimmed = name.trim();

    const existing = await db
      .select({ id: paymentStatuses.id })
      .from(paymentStatuses)
      .where(and(eq(paymentStatuses.tenantId, tenantId), ilike(paymentStatuses.name, trimmed)))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json({ error: `Status pembayaran "${trimmed}" sudah terdaftar` }, { status: 409 });
    }

    const [created] = await db
      .insert(paymentStatuses)
      .values({ name: trimmed, description: description?.trim() || null, tenantId })
      .returning();

    return NextResponse.json({ paymentStatus: created }, { status: 201 });
  } catch (error) {
    console.error("Create payment status error:", error);
    return NextResponse.json({ error: "Gagal menambah status pembayaran" }, { status: 500 });
  }
}
