import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { paPatients } from "@/db/schema";
import { eq, and, ilike, or, desc, sql } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";

// Pasien Patologi Anatomik (PA) — data terpisah dari pasien lab rutin
export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ paPatients: [], total: 0 });
  }

  try {
    const tenantId = await getEffectiveTenantId(user);
    const search = request.nextUrl.searchParams.get("search") || "";

    const conditions: any[] = [eq(paPatients.tenantId, tenantId)];
    if (search) {
      conditions.push(
        or(
          ilike(paPatients.name, `%${search}%`),
          ilike(paPatients.noPa, `%${search}%`),
          ilike(paPatients.noRm, `%${search}%`)
        )!
      );
    }
    const whereClause = and(...conditions);

    const data = await db
      .select()
      .from(paPatients)
      .where(whereClause)
      .orderBy(desc(paPatients.createdAt))
      .limit(200);

    return NextResponse.json({ paPatients: data, total: data.length });
  } catch (error) {
    console.error("Get PA patients error:", error);
    return NextResponse.json({ paPatients: [], total: 0 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      noRm,
      noPa,
      name,
      dateOfBirth,
      age,
      gender,
      address,
      asalRuangan,
      birthPlace,
      nik,
      phone,
      sampleLocation,
      malignant,
      receiveDate,
      reportDate,
      referralSource,
      paymentStatus,
      doctorId,
      doctorName,
      examinationType,
      diagnosis,
      makroskopis,
      mikroskopis,
      kesan,
      saran,
      catatan,
      topografi,
      morfologi,
      selectedTemplates,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Nama pasien wajib diisi" }, { status: 400 });
    }

    if (!(await isDbAvailable())) {
      return NextResponse.json({ error: "Database tidak tersedia" }, { status: 503 });
    }

    const tenantId = await getEffectiveTenantId(user);

    // Auto nomor PA bila dikosongkan: PA-<tahun>-<urut>
    let finalNoPa = noPa?.trim() || "";
    if (!finalNoPa) {
      const year = new Date().getFullYear();
      const maxSeq = await db.execute(sql`
        SELECT COALESCE(MAX(SUBSTRING(no_pa FROM '[0-9]+$')::int), 0) AS max_no
        FROM pa_patients
        WHERE tenant_id = ${tenantId} AND no_pa LIKE ${`PA-${year}-%`}
      `);
      const next = Number((maxSeq.rows[0] as any)?.max_no || 0) + 1;
      finalNoPa = `PA-${year}-${String(next).padStart(4, "0")}`;
    } else {
      const dup = await db
        .select({ id: paPatients.id })
        .from(paPatients)
        .where(and(eq(paPatients.tenantId, tenantId), eq(paPatients.noPa, finalNoPa)))
        .limit(1);
      if (dup.length > 0) {
        return NextResponse.json(
          { error: `No. PA "${finalNoPa}" sudah terdaftar` },
          { status: 409 }
        );
      }
    }

    const [created] = await db
      .insert(paPatients)
      .values({
        noRm: noRm?.trim() || null,
        noPa: finalNoPa,
        name: name.trim(),
        dateOfBirth: dateOfBirth || null,
        age: age || null,
        gender: gender || null,
        address: address?.trim() || null,
        asalRuangan: asalRuangan || null,
        birthPlace: birthPlace?.trim() || null,
        nik: nik?.trim() || null,
        phone: phone?.trim() || null,
        sampleLocation: sampleLocation?.trim() || null,
        malignant: typeof malignant === "boolean" ? malignant : null,
        receiveDate: receiveDate || null,
        reportDate: reportDate || null,
        referralSource: referralSource || null,
        paymentStatus: paymentStatus || null,
        doctorId: doctorId ? parseInt(String(doctorId)) : null,
        doctorName: doctorName?.trim() || null,
        examinationType: examinationType || null,
        diagnosis: diagnosis?.trim() || null,
        // Laporan PA — teks bebas (tanpa batas panjang)
        makroskopis: makroskopis?.trim() || null,
        mikroskopis: mikroskopis?.trim() || null,
        kesan: kesan?.trim() || null,
        saran: saran?.trim() || null,
        catatan: catatan?.trim() || null,
        topografi: topografi?.trim() || null,
        morfologi: morfologi?.trim() || null,
        selectedTemplates: selectedTemplates || null,
        tenantId,
        createdBy: user.viewAsUserId || user.id,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    return NextResponse.json({ paPatient: created }, { status: 201 });
  } catch (error: any) {
    console.error("Create PA patient error:", error);
    return NextResponse.json(
      { error: error?.message || "Gagal menyimpan data pasien PA" },
      { status: 500 }
    );
  }
}
