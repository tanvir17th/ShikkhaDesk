import { Body, Controller, Get, Inject, Param, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { createTenantSchema, TENANT_STATUS, type CreateTenantInput } from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import { provisionTenant } from "./provisioning.js";

const tenantStatusBody = z.object({ status: z.enum(TENANT_STATUS), reason: z.string().trim().min(5).max(500) });

/** SaaS console (FR-010). Control-plane client: these operations span tenants by design. */
@ApiTags("platform")
@ApiBearerAuth()
@Controller({ path: "platform/tenants", version: "1" })
export class PlatformTenantsController {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions("platform.tenants.read")
  async list() {
    const tenants = await this.db.tenant.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true, slug: true, name: true, status: true, createdAt: true,
        subscriptions: { where: { status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] } }, select: { status: true, plan: { select: { code: true } } } },
        _count: { select: { memberships: true } },
      },
    });
    return tenants.map(({ subscriptions, _count, ...t }) => ({
      ...t,
      subscription: subscriptions[0] ? { status: subscriptions[0].status, plan: subscriptions[0].plan.code } : null,
      memberCount: _count.memberships,
    }));
  }

  @Post()
  @RequirePermissions("platform.tenants.manage")
  async create(@CurrentPrincipal() p: Principal, @Body({ schema: createTenantSchema }) body: CreateTenantInput) {
    const owner = body.owner.identifier.includes("@") ? { email: body.owner.identifier } : { phone: body.owner.identifier };
    const result = await this.db.$transaction((tx) =>
      provisionTenant(tx, {
        name: body.name,
        slug: body.slug,
        planCode: body.planCode,
        timezone: body.timezone,
        defaultLocale: body.defaultLocale,
        owner: { ...owner, fullName: body.owner.fullName },
        createdById: p.userId,
      }),
    );
    return { id: result.tenant.id, slug: result.tenant.slug, status: result.tenant.status, ownerMembershipId: result.ownerMembershipId };
  }

  @Patch(":tenantId/status")
  @RequirePermissions("platform.tenants.manage")
  async setStatus(
    @CurrentPrincipal() p: Principal,
    @Param("tenantId", { schema: z.uuid() }) tenantId: string,
    @Body({ schema: tenantStatusBody }) body: z.infer<typeof tenantStatusBody>,
  ) {
    const before = await this.db.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
    if (!before) throw new AppException("NOT_FOUND", "Tenant not found.");
    await this.db.$transaction(async (tx) => {
      await tx.tenant.update({ where: { id: tenantId }, data: { status: body.status, archivedAt: body.status === "ARCHIVED" ? new Date() : null } });
      if (body.status === "SUSPENDED" || body.status === "ARCHIVED") {
        await tx.refreshToken.updateMany({ where: { activeTenantId: tenantId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "tenant_suspended" } });
      }
      await this.audit.control(
        { tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action: "tenant.status_changed", targetType: "tenant", targetId: tenantId, metadata: { from: before.status, to: body.status, reason: body.reason } },
        tx,
      );
    });
    return { id: tenantId, status: body.status };
  }
}
