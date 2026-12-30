import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { resolveAnalysisAccess } from "@/lib/analysis";

const JWT_SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET || "lis-lab-secret-key-2024-very-secure"
);

async function buildUser(payload: { id: number; name: string; email: string; role: string }) {
  const { canAnalyze, imgAccess, importAccess } = await resolveAnalysisAccess({
    id: payload.id,
    name: payload.name,
    email: payload.email,
    role: payload.role,
  });

  // Ambil nama lengkap dan gelar dari DB (untuk tanda tangan elektronik QR)
  let fullNameTitle: string | null = null;
  try {
    const { isDbAvailable } = await import("@/db");
    if (await isDbAvailable()) {
      const { db } = await import("@/db");
      const { users: usersTable } = await import("@/db/schema");
      const { eq } = await import("drizzle-orm");
      const rows = await db
        .select({ fullNameTitle: usersTable.fullNameTitle, name: usersTable.name })
        .from(usersTable)
        .where(eq(usersTable.id, payload.id))
        .limit(1);
      if (rows[0]) {
        fullNameTitle = rows[0].fullNameTitle || rows[0].name || null;
      }
    } else {
      const { getMutableMockUsers } = await import("@/lib/mock-data");
      const mu = (await getMutableMockUsers()).find((u) => u.id === payload.id);
      fullNameTitle = mu?.fullNameTitle || mu?.name || null;
    }
  } catch {
    fullNameTitle = null;
  }

  return {
    id: payload.id,
    name: payload.name,
    email: payload.email,
    role: payload.role,
    imgAccess,
    importAccess,
    canAnalyze,
    fullNameTitle: fullNameTitle || payload.name,
  };
}

export async function GET(request: NextRequest) {
  // Check Authorization header first
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    try {
      const { payload } = await jwtVerify(authHeader.substring(7), JWT_SECRET);
      return NextResponse.json({
        user: await buildUser(payload as never),
      });
    } catch {}
  }

  // Check cookie
  const token = request.cookies.get("lis_token")?.value;
  if (token) {
    try {
      const { payload } = await jwtVerify(token, JWT_SECRET);
      return NextResponse.json({
        user: await buildUser(payload as never),
      });
    } catch {}
  }

  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
