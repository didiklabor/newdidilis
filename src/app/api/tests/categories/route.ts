import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { testCategories } from "@/db/schema";
import { asc, ilike, sql, and, eq } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockTestCategories } from "@/lib/mock-data";

export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ categories: mockTestCategories });
  }

  try {
    // Multi-tenant: hanya kategori milik akun login (dan sub-akunnya)
    const tenantId = await getEffectiveTenantId(user);
    const categories = await db
      .select()
      .from(testCategories)
      .where(eq(testCategories.tenantId, tenantId))
      .orderBy(asc(testCategories.sortOrder));

    return NextResponse.json({ categories });
  } catch (error) {
    console.error("Get test categories error:", error);
    return NextResponse.json({ categories: mockTestCategories });
  }
}

// Create a new category — superadmin only
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || user.role !== "superadmin") {
    return NextResponse.json(
      { error: "Hanya superadmin yang dapat menambah kategori" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description =
    typeof body.description === "string" && body.description.trim() !== ""
      ? body.description.trim()
      : null;

  if (!name) {
    return NextResponse.json(
      { error: "Nama kategori wajib diisi" },
      { status: 400 }
    );
  }

  if (name.length > 100) {
    return NextResponse.json(
      { error: "Nama kategori maksimal 100 karakter" },
      { status: 400 }
    );
  }

  if (!(await isDbAvailable())) {
    const duplicate = mockTestCategories.find(
      (c) => c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `Kategori "${duplicate.name}" sudah ada` },
        { status: 409 }
      );
    }
    const maxOrder = Math.max(0, ...mockTestCategories.map((c) => c.sortOrder ?? 0));
    const newCategory = {
      id: Math.max(0, ...mockTestCategories.map((c) => c.id)) + 1,
      name,
      description,
      sortOrder: maxOrder + 1,
    };
    mockTestCategories.push(newCategory);
    return NextResponse.json({ category: newCategory }, { status: 201 });
  }

  try {
    // Multi-tenant: kategori baru dimiliki akun login
    const tenantId = await getEffectiveTenantId(user);

    const duplicate = await db
      .select({ id: testCategories.id, name: testCategories.name })
      .from(testCategories)
      .where(and(eq(testCategories.tenantId, tenantId), ilike(testCategories.name, name)))
      .limit(1);

    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Kategori "${duplicate[0].name}" sudah ada` },
        { status: 409 }
      );
    }

    const [maxRow] = await db
      .select({
        maxOrder: sql<number>`COALESCE(MAX(${testCategories.sortOrder}), 0)`,
      })
      .from(testCategories)
      .where(eq(testCategories.tenantId, tenantId));

    const [category] = await db
      .insert(testCategories)
      .values({
        name,
        description,
        sortOrder: Number(maxRow?.maxOrder ?? 0) + 1,
        tenantId,
      })
      .returning();

    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    console.error("Create test category error:", error);
    return NextResponse.json(
      { error: "Gagal menambah kategori" },
      { status: 500 }
    );
  }
}
