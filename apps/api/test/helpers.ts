import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import pg from "pg";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap.js";
import { createControlClient } from "../src/database/prisma.factory.js";

export const PASSWORD = "ShikkhaDesk@2026!";

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ["error"] });
  configureApp(app);
  await app.init();
  return app;
}

export const api = (app: INestApplication) => request(app.getHttpServer());

export async function login(app: INestApplication, identifier: string, extra: Record<string, unknown> = {}) {
  const res = await api(app).post("/api/v1/auth/login").send({ identifier, password: PASSWORD, ...extra });
  if (res.status !== 200) throw new Error(`login ${identifier} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { accessToken: string; refreshToken: string; activeTenantId: string | null; memberships: { tenantId: string; tenantSlug: string }[] };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Schema owner — for fixtures and assertions that must see every tenant. */
export const ownerDb = () => createControlClient(process.env.DATABASE_URL!);

/** Raw connection as the RLS-restricted runtime role (no Prisma in between). */
export const appRolePool = () => new pg.Pool({ connectionString: process.env.APP_DATABASE_URL, max: 1 });

export async function fixtures(db: ReturnType<typeof ownerDb>) {
  const [a, b] = await Promise.all([
    db.tenant.findUniqueOrThrow({ where: { slug: "dhaka-ideal" } }),
    db.tenant.findUniqueOrThrow({ where: { slug: "ctg-model" } }),
  ]);
  const campus = async (code: string) => db.campus.findFirstOrThrow({ where: { code } });
  const membershipOf = async (tenantId: string, who: { email?: string; phone?: string }) =>
    db.membership.findFirstOrThrow({ where: { tenantId, user: who } });
  return {
    a,
    b,
    motijheel: await campus("MOT"),
    mirpur: await campus("MIR"),
    agrabad: await campus("AGR"),
    dic: await db.institution.findFirstOrThrow({ where: { code: "DIC" } }),
    cms: await db.institution.findFirstOrThrow({ where: { code: "CMS" } }),
    membershipOf,
  };
}
