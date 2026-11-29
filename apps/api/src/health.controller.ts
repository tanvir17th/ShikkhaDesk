import { Controller, Get, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "./authz/decorators.js";
import { APP_DB } from "./database/tokens.js";
import type { AppPrismaClient } from "./database/prisma.factory.js";

@ApiTags("ops")
@Controller({ path: "health", version: "1" })
export class HealthController {
  constructor(@Inject(APP_DB) private readonly db: AppPrismaClient) {}

  @Public()
  @Get()
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: "ok" };
  }
}
