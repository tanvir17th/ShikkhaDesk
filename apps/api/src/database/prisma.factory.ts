import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * Columns the tenant runtime role has NO privilege on (migration 0002). Omitting them
 * globally makes Prisma never select them, so data-plane code cannot even try.
 */
export const APP_OMIT = {
  user: { passwordHash: true, failedLoginCount: true, lockedUntil: true, passwordChangedAt: true },
} as const;

export function createAppClient(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 10 }), omit: APP_OMIT });
}

export function createControlClient(connectionString: string) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, max: 5 }) });
}

export type AppPrismaClient = ReturnType<typeof createAppClient>;
export type ControlPrismaClient = ReturnType<typeof createControlClient>;
/** Interactive-transaction client for the tenant data plane. */
export type AppTx = Parameters<Parameters<AppPrismaClient["$transaction"]>[0]>[0];
