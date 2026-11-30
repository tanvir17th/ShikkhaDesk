import { Inject, Injectable } from "@nestjs/common";
import { AppException } from "../common/app-exception.js";
import { requestContext } from "../common/request-context.js";
import type { Principal } from "../authz/principal.js";
import { APP_DB } from "./tokens.js";
import type { AppPrismaClient, AppTx } from "./prisma.factory.js";
import { withTenant } from "./tenant-scope.js";

/**
 * The ONLY way tenant business modules touch the database. The tenant comes from the
 * verified principal in the request context — callers cannot pass a tenant id.
 */
@Injectable()
export class TenantDb {
  constructor(@Inject(APP_DB) private readonly prisma: AppPrismaClient) {}

  run<T>(
    fn: (tx: AppTx) => Promise<T>,
    principal: Principal | undefined = requestContext.get()?.principal,
    options?: { timeoutMs?: number },
  ): Promise<T> {
    if (!principal?.tenant) throw new AppException("TENANT_REQUIRED", "Select an institution first.");
    return withTenant(this.prisma, { tenantId: principal.tenant.tenantId, userId: principal.userId }, fn, options);
  }

  /**
   * System actor inside one tenant (no user). ONLY for flows whose tenant was resolved
   * from a cryptographically verified source — e.g. a signed gateway webhook.
   */
  runAsSystem<T>(tenantId: string, fn: (tx: AppTx) => Promise<T>, options?: { timeoutMs?: number }): Promise<T> {
    return withTenant(this.prisma, { tenantId, userId: null }, fn, options);
  }
}
