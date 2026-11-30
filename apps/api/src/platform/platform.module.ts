import { Inject, Logger, Module, type OnModuleInit } from "@nestjs/common";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import { IdentityModule } from "../identity/identity.module.js";
import { PlatformBillingController } from "./platform-billing.controller.js";
import { PlatformTenantsController } from "./platform.controller.js";
import { PlatformSupportController } from "./support-access.js";
import { syncPermissionCatalog, syncSystemRolePermissions } from "./provisioning.js";

@Module({
  imports: [IdentityModule],
  controllers: [PlatformTenantsController, PlatformBillingController, PlatformSupportController],
})
export class PlatformModule implements OnModuleInit {
  private readonly logger = new Logger("Platform");
  constructor(@Inject(CONTROL_DB) private readonly db: ControlPrismaClient) {}

  /** The permission catalog in code is the source of truth; mirror it on boot. */
  async onModuleInit() {
    await syncPermissionCatalog(this.db);
    const roles = await syncSystemRolePermissions(this.db);
    this.logger.log(`permission catalog in sync; system roles +${roles.added}/-${roles.removed} grants`);
  }
}
