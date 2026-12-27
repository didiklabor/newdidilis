import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { labOrders, patients, doctors, orderItems, testCatalog, testPackages, testPackageItems } from "@/db/schema";
import { eq, ilike, or, sql, desc, and, gte, lte, inArray } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockLabOrders, mockPatients, mockTestCatalog, mockTestPackages, addMockOrderItem } from "@/lib/mock-data";
import { EGFREPICode, isCreatinineTestCode, isUreumTestCode } from "@/lib/egfr";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const viewAsUserId = user.viewAsUserId;

  if (!(await isDbAvailable())) {
    const search = request.nextUrl.searchParams.get("search") || "";
    const status = request.nextUrl.searchParams.get("status") || "";
    const recent24 = ["1", "true"].includes(request.nextUrl.searchParams.get("recent24") || "");
    const page = parseInt(request.nextUrl.searchParams.get("page") || "1");
    const limit = parseInt(request.nextUrl.searchParams.get("limit") || "20");

    let filtered = mockLabOrders;
    if (viewAsUserId) {
      filtered = filtered.filter((o) => (o as any).createdBy === viewAsUserId);
    }
    if (recent24 && !search) {
      const cutoff = Date.now() - DAY_MS;
      filtered = filtered.filter((o) => new Date(o.createdAt).getTime() >= cutoff);
    }
    if (search) {
      const q = search.toLowerCase();
      filtered = filtered.filter(
        (o) =>
          o.orderNo.toLowerCase().includes(q) ||
          (o.noPermintaan && o.noPermintaan.toLowerCase().includes(q)) ||
          o.patientName.toLowerCase().includes(q) ||
          o.patientMrn.toLowerCase().includes(q)
      );
    }
    if (status) {
      filtered = filtered.filter((o) => o.status === status);
    }

    const total = filtered.length;
    const start = (page - 1) * limit;
    const paginated = filtered.slice(start, start + limit);

    return NextResponse.json({
      orders: paginated,
      total,
      page,
      totalPages: Math.ceil(total / limit),
    });
  }

  try {
    const search = request.nextUrl.searchParams.get("search") || "";
    const status = request.nextUrl.searchParams.get("status") || "";
    const recent24 = ["1", "true"].includes(request.nextUrl.searchParams.get("recent24") || "");
    const dateFrom = request.nextUrl.searchParams.get("dateFrom") || "";
    const dateTo = request.nextUrl.searchParams.get("dateTo") || "";
    const page = parseInt(request.nextUrl.searchParams.get("page") || "1");
    const limit = parseInt(request.nextUrl.searchParams.get("limit") || "20");
    const offset = (page - 1) * limit;

    // Multi-tenant: setiap akun hanya melihat order tenant-nya sendiri
    const tenantId = await getEffectiveTenantId(user);

    const conditions: any[] = [];
    conditions.push(eq(labOrders.tenantId, tenantId));
    if (recent24 && !search) {
      conditions.push(sql`${labOrders.createdAt} >= now() - interval '24 hours'`);
    }
    if (dateFrom) {
      conditions.push(gte(labOrders.createdAt, new Date(`${dateFrom}T00:00:00`)));
    }
    if (dateTo) {
      conditions.push(lte(labOrders.createdAt, new Date(`${dateTo}T23:59:59.999`)));
    }
    if (search) {
      conditions.push(
        or(
          ilike(labOrders.orderNo, `%${search}%`),
          ilike(labOrders.noPermintaan, `%${search}%`),
          ilike(labOrders.noLab, `%${search}%`),
          ilike(patients.name, `%${search}%`),
          ilike(patients.medicalRecordNo, `%${search}%`)
        )
      );
    }
    if (status) {
      conditions.push(
        eq(
          labOrders.status,
          status as
            | "registered"
            | "sample_collected"
            | "in_progress"
            | "completed"
            | "validated"
            | "reported"
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [data, total] = await Promise.all([
      db
        .select({
          id: labOrders.id,
          orderNo: labOrders.orderNo,
          noPermintaan: labOrders.noPermintaan,
          noLab: labOrders.noLab,
          room: labOrders.room,
          age: labOrders.age,
          status: labOrders.status,
          priority: labOrders.priority,
          clinicalNotes: labOrders.clinicalNotes,
          diagnosis: labOrders.diagnosis,
          totalPrice: labOrders.totalPrice,
          requestDate: labOrders.requestDate,
          resultDate: labOrders.resultDate,
          createdAt: labOrders.createdAt,
          patientId: patients.id,
          patientName: patients.name,
          patientMrn: patients.medicalRecordNo,
          patientGender: patients.gender,
          patientDob: patients.dateOfBirth,
          doctorId: doctors.id,
          doctorName: doctors.name,
          doctorSpecialization: doctors.specialization,
        })
        .from(labOrders)
        .innerJoin(patients, eq(labOrders.patientId, patients.id))
        .leftJoin(doctors, eq(labOrders.doctorId, doctors.id))
        .where(whereClause)
        .orderBy(desc(labOrders.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(labOrders)
        .innerJoin(patients, eq(labOrders.patientId, patients.id))
        .where(whereClause),
    ]);

    return NextResponse.json({
      orders: data,
      total: total[0].count,
      page,
      totalPages: Math.ceil(total[0].count / limit),
    });
  } catch (error) {
    console.error("Get orders error:", error);
    return NextResponse.json({
      orders: mockLabOrders,
      total: mockLabOrders.length,
      page: 1,
      totalPages: 1,
    });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const { patientId, doctorId, priority, clinicalNotes, diagnosis, room, age, testIds } = body;
    if (!patientId || !testIds || testIds.length === 0) {
      return NextResponse.json(
        { error: "Pasien dan minimal satu pemeriksaan wajib dipilih" },
        { status: 400 }
      );
    }
    const patient = mockPatients.find((p) => p.id === patientId);
    if (!patient) {
      return NextResponse.json({ error: "Pasien tidak ditemukan" }, { status: 404 });
    }
    const currentYear = new Date().getFullYear();
    const nextId = Math.max(...mockLabOrders.map((o) => o.id)) + 1;
    const orderNo = "LAB-" + currentYear + "-" + String(nextId).padStart(4, "0");

    // Harga paket punya acuan sendiri: bila tes yang dipilih persis sama
    // dengan isi sebuah paket (dan paket punya harga sendiri), pakai harga paket.
    const reqKey = JSON.stringify([...new Set(testIds as number[])].sort((a: number, b: number) => a - b));
    const matchedPkg = mockTestPackages.find((p) => {
      const key = JSON.stringify([...new Set(p.items.map((i) => i.testId))].sort((a: number, b: number) => a - b));
      return key === reqKey && parseFloat(p.price || "0") > 0;
    });
    const catalogTotal = (testIds as number[]).reduce(
      (s: number, id: number) => s + parseFloat(mockTestCatalog.find((t) => t.id === id)?.price || "0"),
      0
    );
    const orderTotal = matchedPkg ? parseFloat(matchedPkg.price || "0") : catalogTotal;

    const newOrder = {
      id: nextId,
      orderNo,
      noPermintaan: patient.noPermintaan || "REQ-" + currentYear + "-" + String(nextId).padStart(4, "0"),
      noLab: patient.noLab || orderNo,
      patientId,
      patientName: patient.name,
      patientMrn: patient.medicalRecordNo,
      patientGender: patient.gender,
      patientDob: patient.dateOfBirth,
      patientPhone: patient.phone,
      patientBloodType: patient.bloodType,
      patientAge: patient.age,
      patientRoom: patient.room,
      doctorId: doctorId || patient.doctorId || null,
      doctorName: patient.doctorName,
      doctorSpecialization: patient.doctorSpecialization,
      doctorHospital: null,
      room: room || patient.room || null,
      age: age || patient.age || null,
      status: "registered",
      priority: priority || "normal",
      clinicalNotes: clinicalNotes || null,
      diagnosis: diagnosis || patient.diagnosis || null,
      totalPrice: orderTotal.toString(),
      requestDate: new Date(),
      resultDate: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      collectedAt: null,
      completedAt: null,
      validatedAt: null,
    };
    mockLabOrders.push(newOrder);

    const selectedCodes = testIds.map(
      (id: number) => mockTestCatalog.find((t) => t.id === id)?.code
    );
    const hasCreatinine = selectedCodes.some(isCreatinineTestCode);
    const hasUreum = selectedCodes.some(isUreumTestCode);

    for (const testId of testIds) {
      const test = mockTestCatalog.find((t) => t.id === testId);
      if (test) {
        addMockOrderItem(nextId, test.id, test.code, test.name, test.categoryName, test.unit, test.referenceMin, test.referenceMax, test.referenceText);
      }
    }

    if (hasCreatinine && hasUreum) {
      const egfr = mockTestCatalog.find((t) => t.code === EGFREPICode);
      if (egfr) {
        addMockOrderItem(nextId, egfr.id, egfr.code, egfr.name, egfr.categoryName, egfr.unit, egfr.referenceMin, egfr.referenceMax, egfr.referenceText);
      }
    }

    return NextResponse.json({ order: newOrder }, { status: 201 });
  }

  try {
    const body = await request.json();
    const {
      patientId,
      doctorId,
      priority,
      clinicalNotes,
      diagnosis,
      room,
      age,
      testIds,
    } = body;

    if (!patientId || !testIds || testIds.length === 0) {
      return NextResponse.json(
        { error: "Pasien dan minimal satu pemeriksaan wajib dipilih" },
        { status: 400 }
      );
    }

    const [patient] = await db
      .select()
      .from(patients)
      .where(and(eq(patients.id, patientId), eq(patients.tenantId, await getEffectiveTenantId(user))))
      .limit(1);

    if (!patient) {
      return NextResponse.json({ error: "Pasien tidak ditemukan" }, { status: 404 });
    }

    const tenantId = await getEffectiveTenantId(user);

    const currentYear = new Date().getFullYear();

    // Query true max sequence for orderNo in current year
    const maxOrderResult = await db.execute(sql`
      SELECT COALESCE(MAX(SUBSTRING(order_no FROM '[0-9]+$')::int), 0) AS max_order
      FROM lab_orders
      WHERE order_no LIKE ${'LAB-' + currentYear + '-%'}
    `);
    const maxOrder = Number((maxOrderResult.rows[0] as any)?.max_order || 0);
    const nextOrderSeq = maxOrder + 1;
    const orderNo = `LAB-${currentYear}-${String(nextOrderSeq).padStart(4, "0")}`;
    const noPermintaan = patient.noPermintaan || `REQ-${currentYear}-${String(nextOrderSeq).padStart(4, "0")}`;
    const noLab = patient.noLab || orderNo;

    const tests = await db
      .select()
      .from(testCatalog)
      .where(
        and(
          eq(testCatalog.tenantId, tenantId),
          sql`${testCatalog.id} IN (${sql.join(
            testIds.map((id: number) => sql`${id}`),
            sql`, `
          )})`
        )
      );

    if (tests.length === 0) {
      return NextResponse.json(
        { error: "Pemeriksaan tidak ditemukan di katalog akun Anda" },
        { status: 400 }
      );
    }

    tests.sort((a, b) => testIds.indexOf(a.id) - testIds.indexOf(b.id));

    const hasCreatinine = tests.some((t) => isCreatinineTestCode(t.code));
    const hasUreum = tests.some((t) => isUreumTestCode(t.code));
    let autoTests: typeof tests = [];
    if (hasCreatinine && hasUreum) {
      const egfr = await db
        .select()
        .from(testCatalog)
        .where(and(eq(testCatalog.code, EGFREPICode), eq(testCatalog.tenantId, tenantId)))
        .limit(1);
      if (egfr[0] && !tests.some((t) => t.id === egfr[0].id)) {
        autoTests = egfr;
      }
    }
    const allTests = [...tests, ...autoTests];

    const totalPrice = allTests.reduce(
      (sum, t) => sum + parseFloat(t.price || "0"),
      0
    );

    // Harga paket punya acuan sendiri (tidak mengacu harga katalog tes):
    // bila tes yang dipilih persis sama dengan isi sebuah paket aktif yang
    // memiliki harga sendiri, total tagihan = harga paket tersebut.
    let totalPriceFinal = totalPrice;
    const reqKey = JSON.stringify([...new Set(testIds as number[])].sort((a: number, b: number) => a - b));
    const activePkgs = await db
      .select({ id: testPackages.id, price: testPackages.price })
      .from(testPackages)
      .where(and(eq(testPackages.active, true), eq(testPackages.tenantId, tenantId)));
    if (activePkgs.length) {
      const pkgItemRows = await db
        .select({ packageId: testPackageItems.packageId, testId: testPackageItems.testId })
        .from(testPackageItems)
        .where(inArray(testPackageItems.packageId, activePkgs.map((p) => p.id)));
      const itemsByPkg = new Map<number, number[]>();
      for (const row of pkgItemRows) {
        const arr = itemsByPkg.get(row.packageId) || [];
        arr.push(row.testId);
        itemsByPkg.set(row.packageId, arr);
      }
      for (const p of activePkgs) {
        const ids = itemsByPkg.get(p.id) || [];
        const key = JSON.stringify([...new Set(ids)].sort((a: number, b: number) => a - b));
        if (key === reqKey && parseFloat(p.price || "0") > 0) {
          totalPriceFinal = parseFloat(p.price || "0");
          break;
        }
      }
    }

    const now = new Date();

    const [order] = await db
      .insert(labOrders)
      .values({
        orderNo,
        noPermintaan,
        noLab,
        patientId,
        doctorId: doctorId || patient.doctorId || null,
        room: room || patient.room || null,
        age: age || patient.age || null,
        status: "registered",
        priority: priority || "normal",
        clinicalNotes: clinicalNotes || null,
        diagnosis: diagnosis || patient.diagnosis || null,
        totalPrice: totalPriceFinal.toString(),
        requestDate: now,
        createdBy: user.id,
        tenantId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const items = allTests.map((t) => ({
      orderId: order.id,
      testId: t.id,
      resultStatus: "pending" as const,
      unit: t.unit,
      referenceMin: t.referenceMin,
      referenceMax: t.referenceMax,
      referenceText: t.referenceText,
    }));

    await db.insert(orderItems).values(items);

    return NextResponse.json({ order }, { status: 201 });
  } catch (error) {
    console.error("Create order error:", error);
    return NextResponse.json(
      { error: "Gagal membuat order" },
      { status: 500 }
    );
  }
}
