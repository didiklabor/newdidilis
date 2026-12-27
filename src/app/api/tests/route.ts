import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { testCatalog, testCategories } from "@/db/schema";
import { eq, ilike, or, sql, desc, asc, ne, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockTestCatalog } from "@/lib/mock-data";
import { EGFREPICode } from "@/lib/egfr";

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const search = request.nextUrl.searchParams.get("search") || "";
    const all = request.nextUrl.searchParams.get("all") === "true";
    let filtered = mockTestCatalog.filter((t) => t.code !== EGFREPICode);
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.code.toLowerCase().includes(q)
      );
    }
    if (!all) {
      filtered = filtered.slice(0, 50);
    }
    return NextResponse.json({ tests: filtered });
  }

  try {
    const search = request.nextUrl.searchParams.get("search") || "";
    const all = request.nextUrl.searchParams.get("all") === "true";

    // Multi-tenant: hanya katalog tes milik akun login (dan sub-akunnya)
    const tenantId = await getEffectiveTenantId(user);

    const conditions = search
      ? or(
          ilike(testCatalog.name, `%${search}%`),
          ilike(testCatalog.code, `%${search}%`)
        )
      : undefined;

    const whereClause = and(
      conditions,
      ne(testCatalog.code, EGFREPICode),
      eq(testCatalog.tenantId, tenantId)
    );

    const data = await db
      .select({
        id: testCatalog.id,
        code: testCatalog.code,
        name: testCatalog.name,
        categoryId: testCatalog.categoryId,
        categoryName: testCategories.name,
        sampleType: testCatalog.sampleType,
        unit: testCatalog.unit,
        referenceMin: testCatalog.referenceMin,
        referenceMax: testCatalog.referenceMax,
        referenceText: testCatalog.referenceText,
        criticalMin: testCatalog.criticalMin,
        criticalMax: testCatalog.criticalMax,
        criticalTatMinutes: testCatalog.criticalTatMinutes,
        price: testCatalog.price,
        turnaroundHours: testCatalog.turnaroundHours,
        turnaroundMinutes: testCatalog.turnaroundMinutes,
        active: testCatalog.active,
      })
      .from(testCatalog)
      .leftJoin(testCategories, eq(testCatalog.categoryId, testCategories.id))
      .where(whereClause)
      .orderBy(asc(testCategories.sortOrder), asc(testCatalog.code))
      .limit(all ? 1000 : 50);

    return NextResponse.json({ tests: data });
  } catch (error) {
    console.error("Get tests error:", error);
    return NextResponse.json({ tests: mockTestCatalog });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || (user.role !== "admin" && user.role !== "superadmin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const nextId = Math.max(...mockTestCatalog.map((t) => t.id)) + 1;
    const mockMinutes =
      body.turnaroundMinutes !== undefined && body.turnaroundMinutes !== null && body.turnaroundMinutes !== ""
        ? Math.max(1, Math.round(Number(body.turnaroundMinutes)))
        : body.turnaroundHours
          ? Math.round(Number(body.turnaroundHours) * 60)
          : null;
    const newTest = {
      id: nextId,
      ...body,
      turnaroundMinutes: mockMinutes,
      active: body.active !== false,
      createdAt: new Date(),
    };
    mockTestCatalog.push(newTest);
    return NextResponse.json({ test: newTest }, { status: 201 });
  }

  try {
    const body = await request.json();

    // Multi-tenant: katalog tes baru dimiliki akun login
    const tenantId = await getEffectiveTenantId(user);

    // TAT in minutes — stored exactly as entered (no 60-minute minimum).
    // Accept legacy turnaroundHours payloads by converting them to minutes.
    const rawMinutes = body.turnaroundMinutes;
    let tatMinutes: number | null = null;
    if (rawMinutes !== null && rawMinutes !== undefined && String(rawMinutes).trim() !== "") {
      const parsed = Math.round(Number(rawMinutes));
      if (Number.isFinite(parsed) && parsed > 0) tatMinutes = parsed;
    } else if (body.turnaroundHours) {
      tatMinutes = Math.round(Number(body.turnaroundHours) * 60);
    }

    // Auto-generate code if not provided (dicari per-tenant agar antar akun tidak bentrok)
    let testCode = body.code;
    if (!testCode || testCode.trim() === "") {
      const prefix = body.name
        ? body.name.substring(0, 3).toUpperCase()
        : "TST";
      const lastTest = await db
        .select({ code: testCatalog.code })
        .from(testCatalog)
        .where(
          and(
            eq(testCatalog.tenantId, tenantId),
            sql`${testCatalog.code} LIKE ${prefix + "%"}`
          )
        )
        .orderBy(sql`${testCatalog.code} DESC`)
        .limit(1);

      let nextNum = 1;
      if (lastTest.length > 0) {
        const lastCode = lastTest[0].code;
        const numPart = lastCode.replace(prefix, "").replace("-", "");
        const parsed = parseInt(numPart);
        if (!isNaN(parsed)) nextNum = parsed + 1;
      }
      testCode = `${prefix}-${String(nextNum).padStart(3, "0")}`;
    } else {
      // Kode manual — cek duplikat di dalam tenant yang sama
      const duplicate = await db
        .select({ id: testCatalog.id })
        .from(testCatalog)
        .where(and(eq(testCatalog.tenantId, tenantId), ilike(testCatalog.code, String(testCode).trim())))
        .limit(1);
      if (duplicate.length > 0) {
        return NextResponse.json(
          { error: `Kode pemeriksaan "${String(testCode).trim()}" sudah digunakan di akun Anda` },
          { status: 409 }
        );
      }
    }

    const [test] = await db
      .insert(testCatalog)
      .values({
        code: testCode,
        name: body.name,
        categoryId: body.categoryId || null,
        sampleType: body.sampleType || "blood",
        unit: body.unit || null,
        referenceMin: body.referenceMin || null,
        referenceMax: body.referenceMax || null,
        referenceText: body.referenceText || null,
        criticalMin: body.criticalMin || null,
        criticalMax: body.criticalMax || null,
        // TAT nilai kritis (menit) — diinput pada form Tambah Pemeriksaan Baru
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
        tenantId,
      })
      .returning();
    return NextResponse.json({ test }, { status: 201 });
  } catch (error) {
    console.error("Create test error:", error);
    return NextResponse.json(
      { error: "Gagal membuat data pemeriksaan" },
      { status: 500 }
    );
  }
}
