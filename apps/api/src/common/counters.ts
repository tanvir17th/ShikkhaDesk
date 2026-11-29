import type { AppTx } from "../database/prisma.factory.js";

/**
 * Atomic per-tenant sequence (row lock via UPSERT). Runs inside the caller's tenant
 * transaction, so RLS pins it to the current tenant.
 */
export async function nextNumber(tx: AppTx, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO tenant_counters (tenant_id, key, value) VALUES (app_current_tenant_id(), ${key}, 1)
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = tenant_counters.value + 1
    RETURNING value`;
  return rows[0]!.value;
}

export const formatStudentNo = (year: number, n: number) => `STU-${year}-${String(n).padStart(5, "0")}`;
export const formatEmployeeNo = (n: number) => `EMP-${String(n).padStart(5, "0")}`;
