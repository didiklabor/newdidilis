import { db, isDbAvailable } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { AuthUser } from "./auth";

/**
 * Multi-tenant helper.
 *
 * Tenant root = akun induk sebuah data:
 *  - User biasa           -> tenant = id sendiri
 *  - Sub-akun (parentId)  -> tenant = id akun induknya
 *  - Superadmin "View As" -> tenant = root akun yang sedang dilihat
 *
 * Data (pasien, order, dokter, poli, status pembayaran, pasien PA)
 * selalu difilter berdasarkan tenant ini sehingga antar akun tidak bercampur.
 */
export async function resolveTenantRoot(userId: number): Promise<number> {
  try {
    if (await isDbAvailable()) {
      const rows = await db
        .select({ id: users.id, parentId: users.parentId })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      const row = rows[0];
      if (row) return row.parentId ?? row.id;
    }
  } catch {
    // fallthrough
  }
  return userId;
}

export async function getEffectiveTenantId(user: AuthUser): Promise<number> {
  const targetId = user.viewAsUserId ?? user.id;
  return resolveTenantRoot(targetId);
}
