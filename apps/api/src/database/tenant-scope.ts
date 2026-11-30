import type { AppPrismaClient, AppTx } from "./prisma.factory.js";

export interface DbScope {
  tenantId: string;
  /** null = system actor (e.g. a verified payment-gateway webhook). */
  userId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertScope(scope: DbScope) {
  // Values come from the verified principal, but never let anything but a UUID reach set_config.
  if (!UUID.test(scope.tenantId) || (scope.userId !== null && !UUID.test(scope.userId))) throw new Error("Invalid tenant scope");
}

/**
 * Runs `fn` in a transaction whose RLS context is the given tenant + user.
 *
 * set_config(..., is_local => true) is equivalent to SET LOCAL: the setting dies at
 * COMMIT/ROLLBACK, so a pooled connection can never carry one tenant's context into
 * the next request (SRS 7.3 "set and reset safely for every transaction").
 */
export async function withTenant<T>(
  prisma: AppPrismaClient,
  scope: DbScope,
  fn: (tx: AppTx) => Promise<T>,
  options?: { timeoutMs?: number },
): Promise<T> {
  assertScope(scope);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${scope.tenantId}, true), set_config('app.current_user_id', ${scope.userId ?? ""}, true)`;
    return fn(tx);
  }, { timeout: options?.timeoutMs ?? 10_000, maxWait: 5_000 });
}

/**
 * Prisma client extension variant: every single model operation is wrapped in its own
 * batch transaction that first sets the RLS context. Use for simple reads; use
 * `withTenant` when several statements must share one transaction.
 */
export function tenantScoped(prisma: AppPrismaClient, scope: DbScope) {
  assertScope(scope);
  return prisma.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const [, result] = await prisma.$transaction([
            prisma.$executeRaw`SELECT set_config('app.current_tenant_id', ${scope.tenantId}, true), set_config('app.current_user_id', ${scope.userId ?? ""}, true)`,
            query(args),
          ]);
          return result;
        },
      },
    },
  });
}

/** Context for a signed-in user BEFORE a tenant is selected: only their own memberships are visible. */
export async function withUser<T>(prisma: AppPrismaClient, userId: string, fn: (tx: AppTx) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error("Invalid user scope");
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_user_id', ${userId}, true)`;
    return fn(tx);
  });
}
