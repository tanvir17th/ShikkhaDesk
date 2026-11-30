import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Injectable, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { registerPushDeviceSchema } from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { AllowAuthenticated, CurrentPrincipal } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { TenantDb } from "../database/tenant-db.service.js";

type DeviceInput = z.infer<typeof registerPushDeviceSchema>;
const view = (d: { id: string; platform: string; label: string | null; createdAt: Date; lastSeenAt: Date; token: string }) => ({
  id: d.id, platform: d.platform, label: d.label, createdAt: d.createdAt.toISOString(), lastSeenAt: d.lastSeenAt.toISOString(),
  // Tokens are credentials for pushing to someone's phone: never echoed back in full.
  tokenHint: `…${d.token.slice(-6)}`,
});

/**
 * FR-072 push-device registry. A signed-in user registers / revokes THEIR OWN device tokens
 * (RLS policy owner_or_system: nobody else in the tenant can read them; the system worker reads
 * them only to deliver). Re-registering the same token reactivates it (idempotent).
 */
@Injectable()
export class PushDevicesService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  list(p: Principal) {
    return this.db.run(async (tx) => (await tx.pushDevice.findMany({ where: { userId: p.userId, revokedAt: null }, orderBy: { lastSeenAt: "desc" } })).map(view));
  }

  register(p: Principal, input: DeviceInput) {
    return this.db.run(async (tx) => {
      const tenantId = p.tenant!.tenantId;
      const d = await tx.pushDevice.upsert({
        where: { tenantId_userId_token: { tenantId, userId: p.userId, token: input.token } },
        create: { tenantId, userId: p.userId, platform: input.platform, token: input.token, label: input.label ?? null },
        update: { platform: input.platform, label: input.label ?? null, revokedAt: null, lastSeenAt: new Date() },
      });
      await this.audit.inTenant(tx, { tenantId, action: "push.device_registered", targetType: "push_device", targetId: d.id, metadata: { platform: d.platform } });
      return view(d);
    });
  }

  revoke(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const r = await tx.pushDevice.updateMany({ where: { id, userId: p.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (!r.count) throw new AppException("NOT_FOUND", "Device not found.");
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "push.device_revoked", targetType: "push_device", targetId: id });
      return { revoked: true };
    });
  }
}

@ApiTags("communication")
@ApiBearerAuth()
@Controller({ path: "tenant/notifications/devices", version: "1" })
export class PushDevicesController {
  constructor(private readonly devices: PushDevicesService) {}

  @Get()
  @AllowAuthenticated()
  list(@CurrentPrincipal() p: Principal) {
    return this.devices.list(p);
  }

  @Post()
  @AllowAuthenticated()
  register(@CurrentPrincipal() p: Principal, @Body({ schema: registerPushDeviceSchema }) body: DeviceInput) {
    return this.devices.register(p, body);
  }

  @Delete(":id")
  @AllowAuthenticated()
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string) {
    return this.devices.revoke(p, id);
  }
}
