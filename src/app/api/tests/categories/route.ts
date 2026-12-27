import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { testCategories, testCatalog } from "@/db/schema";
import { asc, ilike, sql, and, eq, ne } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockTestCategories, mockTestCatalog } from "@/lib/mock-data";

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

// Rename a category — superadmin only, tenant-scoped
export async function PUT(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || user.role !== "superadmin") {
    return NextResponse.json(
      { error: "Hanya superadmin yang dapat mengubah kategori" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const id = Number(body?.id);
  const name = typeof body?.name === "string" ? body.name.trim() : "";

  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "Kategori tidak valid" }, { status: 400 });
  }
  if (!name) {
    return NextResponse.json({ error: "Nama kategori wajib diisi" }, { status: 400 });
  }
  if (name.length > 100) {
    return NextResponse.json(
      { error: "Nama kategori maksimal 100 karakter" },
      { status: 400 }
    );
  }

  if (!(await isDbAvailable())) {
    const idx = mockTestCategories.findIndex((c) => c.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
    }
    const duplicate = mockTestCategories.find(
      (c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase()
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `Kategori "${duplicate.name}" sudah ada` },
        { status: 409 }
      );
    }
    mockTestCategories[idx] = { ...mockTestCategories[idx], name };
    return NextResponse.json({ category: mockTestCategories[idx] });
  }

  try {
    // Multi-tenant: hanya kategori milik akun login yang dapat diubah
    const tenantId = await getEffectiveTenantId(user);

    const [existing] = await db
      .select({ id: testCategories.id })
      .from(testCategories)
      .where(and(eq(testCategories.id, id), eq(testCategories.tenantId, tenantId)))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
    }

    const duplicate = await db
      .select({ id: testCategories.id, name: testCategories.name })
      .from(testCategories)
      .where(
        and(
          eq(testCategories.tenantId, tenantId),
          ilike(testCategories.name, name),
          ne(testCategories.id, id)
        )
      )
      .limit(1);
    if (duplicate.length > 0) {
      return NextResponse.json(
        { error: `Kategori "${duplicate[0].name}" sudah ada` },
        { status: 409 }
      );
    }

    const [category] = await db
      .update(testCategories)
      .set({ name })
      .where(eq(testCategories.id, id))
      .returning();

    return NextResponse.json({ category });
  } catch (error) {
    console.error("Update test category error:", error);
    return NextResponse.json(
      { error: "Gagal mengubah kategori" },
      { status: 500 }
    );
  }
}

// Permanently delete a category — superadmin only, tenant-scoped.
// Tes yang masih memakai kategori ini menjadi tanpa kategori (category_id = NULL).
export async function DELETE(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || user.role !== "superadmin") {
    return NextResponse.json(
      { error: "Hanya superadmin yang dapat menghapus kategori" },
      { status: 403 }
    );
  }

  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "Kategori tidak valid" }, { status: 400 });
  }

  if (!(await isDbAvailable())) {
    const idx = mockTestCategories.findIndex((c) => c.id === id);
    if (idx === -1) {
      return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
    }
    mockTestCategories.splice(idx, 1);
    for (const t of mockTestCatalog) {
      if (t.categoryId === id) t.categoryId = null;
    }
    return NextResponse.json({ success: true });
  }

  try {
    // Multi-tenant: hanya kategori milik akun login yang dapat dihapus
    const tenantId = await getEffectiveTenantId(user);

    const [existing] = await db
      .select({ id: testCategories.id })
      .from(testCategories)
      .where(and(eq(testCategories.id, id), eq(testCategories.tenantId, tenantId)))
      .limit(1);
    if (!existing) {
      return NextResponse.json({ error: "Kategori tidak ditemukan" }, { status: 404 });
    }

    // Lepaskan referensi tes pada tenant ini agar hapus permanen tidak terblokir FK
    await db
      .update(testCatalog)
      .set({ categoryId: null })
      .where(and(eq(testCatalog.categoryId, id), eq(testCatalog.tenantId, tenantId)));

    await db.delete(testCategories).where(eq(testCategories.id, id));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete test category error:", error);
    return NextResponse.json(
      { error: "Gagal menghapus kategori" },
      { status: 500 }
    );
  }
}
