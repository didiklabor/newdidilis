import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { letterheadSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { getEffectiveTenantId } from "@/lib/tenant";
import { mockLetterhead } from "@/lib/mock-data";

export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ settings: mockLetterhead });
  }

  try {
    // Multi-tenant: kop surat milik akun login (dan sub-akunnya)
    const tenantId = await getEffectiveTenantId(user);
    const [settings] = await db
      .select()
      .from(letterheadSettings)
      .where(eq(letterheadSettings.tenantId, tenantId))
      .limit(1);
    return NextResponse.json({ settings: settings || null });
  } catch (error) {
    console.error("Get letterhead error:", error);
    return NextResponse.json({ settings: mockLetterhead });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    const body = await request.json();
    const { pemda, hospitalName, hospitalAddress, hospitalEmail, hospitalPhone, alamatSurat, logoLeft, logoRight } = body;
    Object.assign(mockLetterhead, {
      pemda: pemda || mockLetterhead.pemda,
      hospitalName: hospitalName || mockLetterhead.hospitalName,
      hospitalAddress: hospitalAddress || mockLetterhead.hospitalAddress,
      hospitalEmail: hospitalEmail || mockLetterhead.hospitalEmail,
      hospitalPhone: hospitalPhone || mockLetterhead.hospitalPhone,
      alamatSurat: alamatSurat || mockLetterhead.alamatSurat,
      logoLeft: logoLeft || mockLetterhead.logoLeft,
      logoRight: logoRight || mockLetterhead.logoRight,
    });
    return NextResponse.json({ settings: mockLetterhead });
  }

  try {
    const body = await request.json();
    const { pemda, hospitalName, hospitalAddress, hospitalEmail, hospitalPhone, alamatSurat, logoLeft, logoRight } = body;

    const cleanAlamatSurat =
      typeof alamatSurat === "string" && alamatSurat.trim() !== ""
        ? alamatSurat.trim().slice(0, 255)
        : null;

    // Multi-tenant: simpan kop surat milik akun login
    const tenantId = await getEffectiveTenantId(user);
    const [existing] = await db
      .select()
      .from(letterheadSettings)
      .where(eq(letterheadSettings.tenantId, tenantId))
      .limit(1);

    let settings;
    if (existing) {
      [settings] = await db
        .update(letterheadSettings)
        .set({
          pemda: pemda || null,
          hospitalName: hospitalName || null,
          hospitalAddress: hospitalAddress || null,
          hospitalEmail: hospitalEmail || null,
          hospitalPhone: hospitalPhone || null,
          alamatSurat: cleanAlamatSurat,
          logoLeft: logoLeft || null,
          logoRight: logoRight || null,
          updatedAt: new Date(),
        })
        .where(eq(letterheadSettings.id, existing.id))
        .returning();
    } else {
      [settings] = await db
        .insert(letterheadSettings)
        .values({
          pemda: pemda || null,
          hospitalName: hospitalName || null,
          hospitalAddress: hospitalAddress || null,
          hospitalEmail: hospitalEmail || null,
          hospitalPhone: hospitalPhone || null,
          alamatSurat: cleanAlamatSurat,
          logoLeft: logoLeft || null,
          logoRight: logoRight || null,
          tenantId,
        })
        .returning();
    }

    return NextResponse.json({ settings });
  } catch (error) {
    console.error("Save letterhead error:", error);
    return NextResponse.json({ error: "Gagal menyimpan pengaturan" }, { status: 500 });
  }
}
