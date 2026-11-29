import { Inject, Logger, Module, type OnModuleInit } from "@nestjs/common";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import { IdentityModule } from "../identity/identity.module.js";
import { PlatformTenantsController } from "./platform.controller.js";
import { syncPermissionCatalog } from "./provisioning.js";

@Module({
  imports: [IdentityModule],
  controllers: [PlatformTenantsController],
})
export class PlatformModule implements OnModuleInit {
  private readonly logger = new Logger("Platform");
  constructor(@Inject(CONTROL_DB) private readonly db: ControlPrismaClient) {}

  /** The permission catalog in code is the source of truth; mirror it on boot. */
  async onModuleInit() {
    await syncPermissionCatalog(this.db);
    this.logger.log("permission catalog in sync");
  }
}
