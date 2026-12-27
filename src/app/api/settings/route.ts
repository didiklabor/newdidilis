import { NextRequest, NextResponse } from "next/server";
import { db, isDbAvailable } from "@/db";
import { appSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getAuthUser } from "@/lib/auth";
import { mockAppSettings } from "@/lib/mock-data";

/**
 * Pengaturan aplikasi (hanya superadmin yang bisa mengubah).
 * GET  : semua user yang sudah login boleh membaca (dipakai sidebar, auto logout, QR penanggung jawab).
 * PUT  : hanya superadmin.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!(await isDbAvailable())) {
    return NextResponse.json({ settings: mockAppSettings });
  }

  try {
    const [settings] = await db.select().from(appSettings).limit(1);
    return NextResponse.json({ settings: settings || null });
  } catch (error) {
    console.error("Get app settings error:", error);
    return NextResponse.json({ settings: null });
  }
}

export async function PUT(request: NextRequest) {
  const user = await getAuthUser();
  if (!user || user.role !== "superadmin") {
    return NextResponse.json({ error: "Hanya superadmin yang dapat mengubah pengaturan" }, { status: 403 });
  }

  const body = await request.json();
  const {
    dokterPjKlinik,
    dokterPjPa,
    autoLogoutMinutes,
    sidebarColor,
    sidebarFontSize,
    sidebarFontWeight,
    alamatSurat,
  } = body;

  const cleanStr = (v: unknown, max: number) => {
    const s = String(v ?? "").trim();
    return s ? s.slice(0, max) : null;
  };

  const minutesRaw = autoLogoutMinutes === null || autoLogoutMinutes === undefined || autoLogoutMinutes === ""
    ? null
    : Math.max(0, Math.min(1440, parseInt(String(autoLogoutMinutes), 10) || 0));
  const minutes = minutesRaw === 0 ? null : minutesRaw;

  const sizeRaw = sidebarFontSize === null || sidebarFontSize === undefined || sidebarFontSize === ""
    ? null
    : Math.max(10, Math.min(24, parseInt(String(sidebarFontSize), 10) || 0));
  const fontSize = sizeRaw && sizeRaw >= 10 ? sizeRaw : null;

  const weightAllowed = ["normal", "medium", "semibold", "bold"];
  const weight = weightAllowed.includes(String(sidebarFontWeight || "")) ? String(sidebarFontWeight) : null;

  // Validasi warna hex sederhana
  const colorRaw = cleanStr(sidebarColor, 20);
  const color = colorRaw && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(colorRaw) ? colorRaw : null;

  if (!(await isDbAvailable())) {
    Object.assign(mockAppSettings, {
      dokterPjKlinik: dokterPjKlinik !== undefined ? cleanStr(dokterPjKlinik, 255) : mockAppSettings.dokterPjKlinik,
      dokterPjPa: dokterPjPa !== undefined ? cleanStr(dokterPjPa, 255) : mockAppSettings.dokterPjPa,
      autoLogoutMinutes: autoLogoutMinutes !== undefined ? minutes : mockAppSettings.autoLogoutMinutes,
      sidebarColor: sidebarColor !== undefined ? color : mockAppSettings.sidebarColor,
      sidebarFontSize: sidebarFontSize !== undefined ? fontSize : mockAppSettings.sidebarFontSize,
      sidebarFontWeight: sidebarFontWeight !== undefined ? weight : mockAppSettings.sidebarFontWeight,
      alamatSurat: alamatSurat !== undefined ? cleanStr(alamatSurat, 255) : mockAppSettings.alamatSurat,
    });
    return NextResponse.json({ settings: mockAppSettings });
  }

  try {
    const values = {
      dokterPjKlinik: dokterPjKlinik !== undefined ? cleanStr(dokterPjKlinik, 255) : undefined,
      dokterPjPa: dokterPjPa !== undefined ? cleanStr(dokterPjPa, 255) : undefined,
      autoLogoutMinutes: autoLogoutMinutes !== undefined ? minutes : undefined,
      sidebarColor: sidebarColor !== undefined ? color : undefined,
      sidebarFontSize: sidebarFontSize !== undefined ? fontSize : undefined,
      sidebarFontWeight: sidebarFontWeight !== undefined ? weight : undefined,
      alamatSurat: alamatSurat !== undefined ? cleanStr(alamatSurat, 255) : undefined,
      updatedAt: new Date(),
    };

    const [existing] = await db.select().from(appSettings).limit(1);

    let settings;
    if (existing) {
      const set: Record<string, unknown> = { updatedAt: values.updatedAt };
      if (values.dokterPjKlinik !== undefined) set.dokterPjKlinik = values.dokterPjKlinik;
      if (values.dokterPjPa !== undefined) set.dokterPjPa = values.dokterPjPa;
      if (values.autoLogoutMinutes !== undefined) set.autoLogoutMinutes = values.autoLogoutMinutes;
      if (values.sidebarColor !== undefined) set.sidebarColor = values.sidebarColor;
      if (values.sidebarFontSize !== undefined) set.sidebarFontSize = values.sidebarFontSize;
      if (values.sidebarFontWeight !== undefined) set.sidebarFontWeight = values.sidebarFontWeight;
      if (values.alamatSurat !== undefined) set.alamatSurat = values.alamatSurat;
      [settings] = await db
        .update(appSettings)
        .set(set)
        .where(eq(appSettings.id, existing.id))
        .returning();
    } else {
      [settings] = await db
        .insert(appSettings)
        .values({
          dokterPjKlinik: values.dokterPjKlinik ?? null,
          dokterPjPa: values.dokterPjPa ?? null,
          autoLogoutMinutes: values.autoLogoutMinutes ?? null,
          sidebarColor: values.sidebarColor ?? null,
          sidebarFontSize: values.sidebarFontSize ?? null,
          sidebarFontWeight: values.sidebarFontWeight ?? null,
          alamatSurat: values.alamatSurat ?? null,
        })
        .returning();
    }

    return NextResponse.json({ settings });
  } catch (error) {
    console.error("Save app settings error:", error);
    return NextResponse.json({ error: "Gagal menyimpan pengaturan" }, { status: 500 });
  }
}
