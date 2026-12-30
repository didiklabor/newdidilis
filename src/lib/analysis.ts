import { isDbAvailable } from "@/db";
import { getMutableMockUsers } from "@/lib/mock-data";
import type { AuthUser } from "@/lib/auth";

export function hasAnalysisAccess(role: string, imgAccess?: boolean): boolean {
  return role === "superadmin" || role === "admin" || imgAccess === true;
}

// Hak akses Import Data: superadmin selalu punya, akun lain hanya jika diberikan
// hak akses oleh superadmin (kolom users.import_access)
export function hasImportAccess(role: string, importAccess?: boolean): boolean {
  return role === "superadmin" || importAccess === true;
}

export async function resolveAnalysisAccess(
  user: AuthUser
): Promise<{
  canAnalyze: boolean;
  imgAccess: boolean;
  importAccess: boolean;
}> {
  let imgAccess = false;
  let importAccess = false;

  try {
    if (await isDbAvailable()) {
      const { db } = await import("@/db");
      const { users } = await import("@/db/schema");
      const { eq } = await import("drizzle-orm");
      const [found] = await db
        .select({ imgAccess: users.imgAccess, importAccess: users.importAccess })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      imgAccess = !!found?.imgAccess;
      importAccess = !!found?.importAccess;
    } else {
      const mockUsers = await getMutableMockUsers();
      const found = mockUsers.find((u) => u.id === user.id);
      imgAccess = !!found?.imgAccess;
      importAccess = !!found?.importAccess;
    }
  } catch {
    imgAccess = false;
    importAccess = false;
  }

  return {
    canAnalyze: hasAnalysisAccess(user.role, imgAccess),
    imgAccess,
    importAccess,
  };
}

/**
 * Cek hak akses Import Data untuk user JWT asli (bukan target View As).
 * Dipakai pada endpoint import untuk validasi sisi server.
 */
export async function resolveImportAccess(user: AuthUser): Promise<boolean> {
  try {
    if (await isDbAvailable()) {
      const { db } = await import("@/db");
      const { users } = await import("@/db/schema");
      const { eq } = await import("drizzle-orm");
      const [found] = await db
        .select({ importAccess: users.importAccess })
        .from(users)
        .where(eq(users.id, user.id))
        .limit(1);
      return hasImportAccess(user.role, found?.importAccess);
    }
    const mockUsers = await getMutableMockUsers();
    const found = mockUsers.find((u) => u.id === user.id);
    return hasImportAccess(user.role, found?.importAccess);
  } catch {
    return user.role === "superadmin";
  }
}
