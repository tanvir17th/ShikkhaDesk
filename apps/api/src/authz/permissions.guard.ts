import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AppException } from "../common/app-exception.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { can } from "./access-policy.js";
import { ANY_AUTHENTICATED, IS_PUBLIC, REQUIRED_PERMISSIONS, type PermissionRequirement } from "./decorators.js";
import type { Principal, ResourceScope } from "./principal.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard #2 — deny by default (SRS 10.2). A route must opt in explicitly with
 * @Public, @AllowAuthenticated or @RequirePermissions; anything else is 403.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenantDb: TenantDb,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { principal?: Principal }>();
    const principal = req.principal;
    if (!principal) throw new AppException("UNAUTHENTICATED", "Please sign in.");

    const requirement = this.reflector.getAllAndOverride<PermissionRequirement>(REQUIRED_PERMISSIONS, targets);
    if (!requirement) {
      if (this.reflector.getAllAndOverride<boolean>(ANY_AUTHENTICATED, targets)) return true;
      throw new AppException("FORBIDDEN", "You don’t have access to this action.");
    }

    const needsTenant = requirement.permissions.some((p) => !p.startsWith("platform."));
    if (needsTenant && !principal.tenant) throw new AppException("TENANT_REQUIRED", "Select an institution first.");

    const target = requirement.scope ? await this.resolveScope(requirement.scope, req.params, principal) : undefined;
    for (const permission of requirement.permissions) {
      if (!can(principal, permission, target)) throw new AppException("FORBIDDEN", "You don’t have access to this action.");
    }
    return true;
  }

  /** Looks the resource up INSIDE the caller's tenant (RLS) — a foreign id is simply not found. */
  private async resolveScope(
    scope: NonNullable<PermissionRequirement["scope"]>,
    params: Record<string, string | string[] | undefined>,
    principal: Principal,
  ): Promise<ResourceScope> {
    const param = (name: string) => {
      const v = params[name];
      if (typeof v !== "string" || !UUID.test(v)) throw new AppException("NOT_FOUND", "Not found.");
      return v;
    };
    if (scope.campusParam) {
      const campusId = param(scope.campusParam);
      const campus = await this.tenantDb.run((tx) => tx.campus.findUnique({ where: { id: campusId }, select: { institutionId: true } }), principal);
      if (!campus) throw new AppException("NOT_FOUND", "Not found.");
      return { campusId, institutionId: campus.institutionId };
    }
    if (scope.institutionParam) {
      const institutionId = param(scope.institutionParam);
      const inst = await this.tenantDb.run((tx) => tx.institution.findUnique({ where: { id: institutionId }, select: { id: true } }), principal);
      if (!inst) throw new AppException("NOT_FOUND", "Not found.");
      return { institutionId };
    }
    return {};
  }
}
