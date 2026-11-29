import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from "@nestjs/common";
import { ENV, type Env } from "../config/env.js";
import { TenantDb } from "./tenant-db.service.js";
import { createAppClient, createControlClient, type AppPrismaClient, type ControlPrismaClient } from "./prisma.factory.js";

import { APP_DB, CONTROL_DB } from "./tokens.js";

export { APP_DB, CONTROL_DB };

@Injectable()
class DbLifecycle implements OnApplicationShutdown {
  constructor(
    @Inject(APP_DB) private readonly app: AppPrismaClient,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
  ) {}
  async onApplicationShutdown() {
    await Promise.all([this.app.$disconnect(), this.control.$disconnect()]);
  }
}

@Global()
@Module({
  providers: [
    { provide: APP_DB, inject: [ENV], useFactory: (env: Env) => createAppClient(env.APP_DATABASE_URL) },
    { provide: CONTROL_DB, inject: [ENV], useFactory: (env: Env) => createControlClient(env.CONTROL_DATABASE_URL) },
    DbLifecycle,
    TenantDb,
  ],
  exports: [APP_DB, CONTROL_DB, TenantDb],
})
export class DatabaseModule {}
