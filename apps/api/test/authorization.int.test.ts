import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, fixtures, login, ownerDb } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("deny by default (FR-005, SRS 10.2)", () => {
  it("rejects anonymous calls to protected routes", async () => {
    const res = await api(app).get("/api/v1/tenant/members").expect(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("denies routes outside the role's permissions", async () => {
    const guardian = await login(app, "01911000301");
    await api(app).get("/api/v1/tenant/members").set(bearer(guardian.accessToken)).expect(403);
    const student = await login(app, "01711000101");
    await api(app).get("/api/v1/tenant/audit-logs").set(bearer(student.accessToken)).expect(403);
  });

  it("platform roles grant no tenant data access by role name alone", async () => {
    const sa = await login(app, "superadmin@shikkhadesk.test");
    const res = await api(app).get("/api/v1/tenant/members").set(bearer(sa.accessToken)).expect(403);
    expect(res.body.error.code).toBe("TENANT_REQUIRED");
  });
});

describe("scoped ABAC", () => {
  it("a campus admin can read their own campus but not a sibling campus", async () => {
    const mirpurAdmin = await login(app, "mirpur.admin@dhaka-ideal.test");
    await api(app).get(`/api/v1/tenant/campuses/${fx.mirpur.id}`).set(bearer(mirpurAdmin.accessToken)).expect(200);
    await api(app).get(`/api/v1/tenant/campuses/${fx.motijheel.id}`).set(bearer(mirpurAdmin.accessToken)).expect(403);
  });

  it("an institution-scoped grant covers that institution's campuses", async () => {
    const admin = await login(app, "admin@dhaka-ideal.test");
    await api(app).get(`/api/v1/tenant/campuses/${fx.motijheel.id}`).set(bearer(admin.accessToken)).expect(200);
    await api(app).get(`/api/v1/tenant/campuses/${fx.mirpur.id}`).set(bearer(admin.accessToken)).expect(200);
  });

  it("collection routes are narrowed to the caller's scope", async () => {
    const mirpurAdmin = await login(app, "mirpur.admin@dhaka-ideal.test");
    const res = await api(app).get("/api/v1/tenant/institutions").set(bearer(mirpurAdmin.accessToken)).expect(200);
    expect(res.body.map((i: { code: string }) => i.code)).toEqual(["DIC"]);
  });
});

describe("privilege escalation guards", () => {
  it("an institution admin cannot create a tenant owner", async () => {
    const admin = await login(app, "admin@dhaka-ideal.test");
    await api(app)
      .post("/api/v1/tenant/members")
      .set(bearer(admin.accessToken))
      .send({ identifier: "wannabe.owner@example.test", fullName: "Wannabe Owner", roles: [{ roleKey: "TENANT_OWNER", scopeType: "TENANT" }] })
      .expect(403);
  });

  it("an institution admin cannot grant tenant-wide roles", async () => {
    const admin = await login(app, "admin@dhaka-ideal.test");
    await api(app)
      .post("/api/v1/tenant/members")
      .set(bearer(admin.accessToken))
      .send({ identifier: "tenantwide@example.test", fullName: "Tenant Wide", roles: [{ roleKey: "ACCOUNTANT", scopeType: "TENANT" }] })
      .expect(403);
  });

  it("an institution admin can invite a teacher within their institution", async () => {
    const admin = await login(app, "admin@dhaka-ideal.test");
    const res = await api(app)
      .post("/api/v1/tenant/members")
      .set(bearer(admin.accessToken))
      .send({ identifier: "new.teacher@example.test", fullName: "Nusrat Jahan", roles: [{ roleKey: "TEACHER", scopeType: "CAMPUS", campusId: fx.mirpur.id }] })
      .expect(201);
    expect(res.body.status).toBe("INVITED");
    const grant = await db.membershipRole.findFirstOrThrow({ where: { membershipId: res.body.id } });
    expect(grant).toMatchObject({ tenantId: fx.a.id, scopeType: "CAMPUS", campusId: fx.mirpur.id, institutionId: fx.dic.id });
  });

  it("nobody can change their own membership status", async () => {
    const owner = await login(app, "principal@dhaka-ideal.test");
    const self = await fx.membershipOf(fx.a.id, { email: "principal@dhaka-ideal.test" });
    await api(app).patch(`/api/v1/tenant/members/${self.id}/status`).set(bearer(owner.accessToken)).send({ status: "SUSPENDED", reason: "oops, myself" }).expect(403);
  });
});

describe("platform console (FR-010)", () => {
  it("super admin lists every tenant; tenant users and support operators cannot manage", async () => {
    const sa = await login(app, "superadmin@shikkhadesk.test");
    const list = await api(app).get("/api/v1/platform/tenants").set(bearer(sa.accessToken)).expect(200);
    expect(list.body.map((t: { slug: string }) => t.slug).sort()).toEqual(expect.arrayContaining(["ctg-model", "dhaka-ideal"]));

    const ownerA = await login(app, "principal@dhaka-ideal.test");
    await api(app).get("/api/v1/platform/tenants").set(bearer(ownerA.accessToken)).expect(403);
    const support = await login(app, "support@shikkhadesk.test");
    await api(app).get("/api/v1/platform/tenants").set(bearer(support.accessToken)).expect(200);
    await api(app)
      .post("/api/v1/platform/tenants")
      .set(bearer(support.accessToken))
      .send({ name: "Nope School", slug: "nope-school", planCode: "STARTER", owner: { identifier: "nope@example.test", fullName: "No Pe" } })
      .expect(403);
  });

  it("provisions a tenant with its own copy of every system role", async () => {
    const sa = await login(app, "superadmin@shikkhadesk.test");
    const res = await api(app)
      .post("/api/v1/platform/tenants")
      .set(bearer(sa.accessToken))
      .send({ name: "Sylhet Green School", slug: "sylhet-green", planCode: "STARTER", owner: { identifier: "owner@sylhet-green.test", fullName: "Abdur Rahim" } })
      .expect(201);
    expect(await db.role.count({ where: { tenantId: res.body.id, isSystem: true } })).toBe(9);
    expect(await db.subscription.count({ where: { tenantId: res.body.id, status: "TRIALING" } })).toBe(1);

    const dup = await api(app)
      .post("/api/v1/platform/tenants")
      .set(bearer(sa.accessToken))
      .send({ name: "Dup", slug: "sylhet-green", planCode: "STARTER", owner: { identifier: "dup@example.test", fullName: "Dup Owner" } })
      .expect(409);
    expect(dup.body.error.code).toBe("CONFLICT");
  });

  it("suspending a tenant cuts off its members immediately", async () => {
    const sa = await login(app, "superadmin@shikkhadesk.test");
    const t = await db.tenant.findUniqueOrThrow({ where: { slug: "sylhet-green" } });
    // Give the new owner a password so they can sign in.
    const { PasswordService } = await import("../src/identity/password.service.js");
    await db.user.update({ where: { email: "owner@sylhet-green.test" }, data: { passwordHash: await new PasswordService().hash("ShikkhaDesk@2026!") } });
    await db.membership.updateMany({ where: { tenantId: t.id }, data: { status: "ACTIVE" } });
    const owner = await login(app, "owner@sylhet-green.test");
    await api(app).get("/api/v1/tenant/roles").set(bearer(owner.accessToken)).expect(200);

    await api(app).patch(`/api/v1/platform/tenants/${t.id}/status`).set(bearer(sa.accessToken)).send({ status: "SUSPENDED", reason: "Non-payment test" }).expect(200);
    const res = await api(app).get("/api/v1/tenant/roles").set(bearer(owner.accessToken));
    expect(res.status).toBeGreaterThanOrEqual(401);
  });
});
