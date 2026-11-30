import { Body, Controller, Get, Injectable, Patch } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { DEFAULT_TENANT_SETTINGS, updateTenantSettingsSchema, type TenantSettings } from "@shikkhadesk/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";

/** Tenant-level policies. Absent row = defaults (every policy off). */
@Injectable()
export class TenantSettingsService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  static async read(tx: AppTx, tenantId: string): Promise<TenantSettings> {
    const s = await tx.tenantSettings.findUnique({ where: { tenantId } });
    return s ? { notifyGuardianOnAbsence: s.notifyGuardianOnAbsence, smsAnnouncements: s.smsAnnouncements, pushNotifications: s.pushNotifications } : { ...DEFAULT_TENANT_SETTINGS };
  }

  get(p: Principal) {
    return this.db.run((tx) => TenantSettingsService.read(tx, p.tenant!.tenantId));
  }

  update(p: Principal, input: z.infer<typeof updateTenantSettingsSchema>) {
    return this.db.run(async (tx) => {
      const tenantId = p.tenant!.tenantId;
      const before = await TenantSettingsService.read(tx, tenantId);
      await tx.tenantSettings.upsert({ where: { tenantId }, create: { tenantId, ...before, ...input, updatedById: p.userId }, update: { ...input, updatedById: p.userId } });
      const after = await TenantSettingsService.read(tx, tenantId);
      await this.audit.inTenant(tx, { tenantId, action: "tenant.settings.updated", targetType: "tenant", targetId: tenantId, metadata: { before, after } });
      return after;
    });
  }
}

@ApiTags("tenant")
@ApiBearerAuth()
@Controller({ path: "tenant/settings", version: "1" })
export class TenantSettingsController {
  constructor(private readonly settings: TenantSettingsService) {}

  @Get()
  @RequirePermissions("tenant.settings.read")
  get(@CurrentPrincipal() p: Principal) {
    return this.settings.get(p);
  }

  @Patch()
  @RequirePermissions("tenant.settings.manage")
  update(@CurrentPrincipal() p: Principal, @Body({ schema: updateTenantSettingsSchema }) body: z.infer<typeof updateTenantSettingsSchema>) {
    return this.settings.update(p, body);
  }
}
