import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { doctors } from "@/db/schema";
import { eq, ilike, or, desc, and } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockDoctors } from "@/lib/mock-data";

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const search = request.nextUrl.searchParams.get("search") || "";
    let filtered = mockDoctors;
    if (search) {
      const q = search.toLowerCase();
      filtered = mockDoctors.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.specialization && d.specialization.toLowerCase().includes(q))
      );
    }
    return NextResponse.json({ doctors: filtered });
  }

  const search = request.nextUrl.searchParams.get("search") || "";

  try {
    // Multi-tenant: setiap akun hanya melihat dokter milik tenant-nya sendiri
    const tenantId = await getEffectiveTenantId(user);

    const conditions: any[] = [eq(doctors.tenantId, tenantId)];
    if (search) {
      conditions.push(
        or(
          ilike(doctors.name, `%${search}%`),
          ilike(doctors.specialization, `%${search}%`)
        )!
      );
    }

    const data = await db
      .select()
      .from(doctors)
      .where(and(...conditions))
      .orderBy(desc(doctors.createdAt));

    return NextResponse.json({ doctors: data });
  } catch (error) {
    console.error("Get doctors error:", error);
    return NextResponse.json({ doctors: mockDoctors });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const newDoctor = {
      id: Math.max(...mockDoctors.map((d) => d.id)) + 1,
      ...body,
      createdAt: new Date(),
    };
    mockDoctors.push(newDoctor);
    return NextResponse.json({ doctor: newDoctor }, { status: 201 });
  }

  try {
    const body = await request.json();
    const tenantId = await getEffectiveTenantId(user);

    // Cegah duplikat nama dokter pada tenant yang sama
    const existing = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.tenantId, tenantId), ilike(doctors.name, body.name?.trim())))
      .limit(1);
    if (existing.length > 0) {
      return NextResponse.json(
        { error: `Dokter "${body.name}" sudah terdaftar` },
        { status: 409 }
      );
    }

    const [doctor] = await db
      .insert(doctors)
      .values({ ...body, tenantId })
      .returning();
    return NextResponse.json({ doctor }, { status: 201 });
  } catch (error) {
    console.error("Create doctor error:", error);
    return NextResponse.json(
      { error: "Gagal membuat data dokter" },
      { status: 500 }
    );
  }
}
