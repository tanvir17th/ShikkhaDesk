import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InMemoryOutbox } from "../src/identity/notifications.js";
import { PasswordService } from "../src/identity/password.service.js";
import { api, bearer, createApp, fixtures, login, ownerDb, PASSWORD } from "./helpers.js";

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

/** Fresh single-tenant user so destructive auth tests never disturb the shared fixtures. */
async function throwawayUser(email: string) {
  const hash = await new PasswordService().hash(PASSWORD);
  const user = await db.user.create({ data: { email, fullName: "Throwaway", passwordHash: hash } });
  const role = await db.role.findFirstOrThrow({ where: { tenantId: fx.a.id, key: "ACCOUNTANT" } });
  const m = await db.membership.create({ data: { tenantId: fx.a.id, userId: user.id, status: "ACTIVE" } });
  await db.membershipRole.create({ data: { tenantId: fx.a.id, membershipId: m.id, roleId: role.id, scopeType: "TENANT" } });
  return user;
}

describe("login (FR-001, SRS 10.1)", () => {
  it("never reveals whether an account exists", async () => {
    const unknown = await api(app).post("/api/v1/auth/login").send({ identifier: "nobody@example.test", password: "whatever-123" }).expect(401);
    const wrong = await api(app).post("/api/v1/auth/login").send({ identifier: "principal@dhaka-ideal.test", password: "wrong-password" }).expect(401);
    expect(unknown.body.error).toMatchObject({ code: "INVALID_CREDENTIALS", message: wrong.body.error.message });
  });

  it("accepts a Bangladeshi mobile number as identifier", async () => {
    const s = await login(app, "017 1100-0101");
    expect(s.activeTenantId).toBe(fx.a.id);
  });

  it("auto-selects the only tenant; multi-tenant users must choose", async () => {
    expect((await login(app, "accounts@dhaka-ideal.test")).activeTenantId).toBe(fx.a.id);
    const rahima = await login(app, "rahima.akter@example.test");
    expect(rahima.activeTenantId).toBeNull();
    expect(rahima.memberships.map((m) => m.tenantSlug).sort()).toEqual(["ctg-model", "dhaka-ideal"]);
  });

  it("verifies a subdomain tenant hint against membership", async () => {
    expect((await login(app, "rahima.akter@example.test", { tenantSlug: "ctg-model" })).activeTenantId).toBe(fx.b.id);
    await api(app).post("/api/v1/auth/login").send({ identifier: "principal@dhaka-ideal.test", password: PASSWORD, tenantSlug: "ctg-model" }).expect(403);
  });

  it("a suspended membership grants no tenant", async () => {
    const s = await login(app, "former.teacher@ctg-model.test");
    expect(s.memberships).toEqual([]);
    expect(s.activeTenantId).toBeNull();
    await api(app).get("/api/v1/tenant/institutions").set(bearer(s.accessToken)).expect(403);
  });

  it("locks the account after 5 failed attempts", async () => {
    const u = await throwawayUser("lockout@example.test");
    for (let i = 0; i < 5; i++) await api(app).post("/api/v1/auth/login").send({ identifier: u.email, password: "wrong-password" }).expect(401);
    await api(app).post("/api/v1/auth/login").send({ identifier: u.email, password: PASSWORD }).expect(401);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).lockedUntil).not.toBeNull();
  });

  it("stores refresh tokens only as hashes", async () => {
    const s = await login(app, "accounts@dhaka-ideal.test");
    const rows = await db.refreshToken.findMany({ where: { tokenHash: s.refreshToken } });
    expect(rows).toEqual([]);
  });
});

describe("tenant switching (FR-006)", () => {
  it("switches only into tenants with an active membership, and retires the old binding", async () => {
    const s = await login(app, "rahima.akter@example.test");
    await api(app).get("/api/v1/tenant/institutions").set(bearer(s.accessToken)).expect(403); // TENANT_REQUIRED

    const inA = await api(app).post("/api/v1/auth/switch-tenant").set(bearer(s.accessToken)).send({ tenantId: fx.a.id }).expect(200);
    const instA = await api(app).get("/api/v1/tenant/institutions").set(bearer(inA.body.accessToken)).expect(200);
    expect(instA.body.map((i: { code: string }) => i.code)).toEqual(["DIC"]);
    // Teacher + coordinator in A: no member.read
    await api(app).get("/api/v1/tenant/members").set(bearer(inA.body.accessToken)).expect(403);

    const inB = await api(app).post("/api/v1/auth/switch-tenant").set(bearer(inA.body.accessToken)).send({ tenantId: fx.b.id }).expect(200);
    const meB = await api(app).get("/api/v1/auth/me").set(bearer(inB.body.accessToken)).expect(200);
    expect(meB.body.activeTenantId).toBe(fx.b.id);
    // In B she is only a TEACHER: she sees B's institution only, and the A-side
    // coordinator permissions do not travel with her.
    const instB = await api(app).get("/api/v1/tenant/institutions").set(bearer(inB.body.accessToken)).expect(200);
    expect(instB.body.map((i: { code: string }) => i.code)).toEqual(["CMS"]);
    await api(app).get("/api/v1/tenant/members").set(bearer(inB.body.accessToken)).expect(403);
    await api(app).post("/api/v1/tenant/academic-years").set(bearer(inB.body.accessToken)).send({ institutionId: instB.body[0].id, name: "X", startDate: "2040-01-01", endDate: "2040-12-31" }).expect(403);

    // The tenant-A access token is dead once the session moved to B.
    const stale = await api(app).get("/api/v1/tenant/institutions").set(bearer(inA.body.accessToken)).expect(401);
    expect(stale.body.error.code).toBe("TOKEN_REVOKED");
  });
});

describe("refresh token rotation (FR-008)", () => {
  it("rotates on every use and kills the family when a rotated token is replayed", async () => {
    const s = await login(app, "accounts@dhaka-ideal.test");
    const r1 = await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);

    // Replay of the first (already rotated) token → theft assumed.
    const replay = await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(401);
    expect(replay.body.error.code).toBe("TOKEN_REVOKED");
    // …which also revokes the legitimate successor and its access tokens.
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: r1.body.refreshToken }).expect(401);
    await api(app).get("/api/v1/auth/me").set(bearer(r1.body.accessToken)).expect(401);
    expect(await db.auditLog.count({ where: { action: "auth.refresh.reuse_detected" } })).toBeGreaterThan(0);
  });

  it("logout revokes the session immediately", async () => {
    const s = await login(app, "accounts@dhaka-ideal.test");
    await api(app).post("/api/v1/auth/logout").set(bearer(s.accessToken)).expect(204);
    await api(app).get("/api/v1/auth/me").set(bearer(s.accessToken)).expect(401);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(401);
  });

  it("rejects an expired refresh token", async () => {
    const s = await login(app, "accounts@dhaka-ideal.test");
    const { createHash } = await import("node:crypto");
    await db.refreshToken.update({ where: { tokenHash: createHash("sha256").update(s.refreshToken).digest("hex") }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(401);
    expect(res.body.error.code).toBe("TOKEN_EXPIRED");
  });
});

describe("password reset (FR-002)", () => {
  it("is single-use, time-limited and revokes every session", async () => {
    const u = await throwawayUser("reset.me@example.test");
    const outbox = app.get(InMemoryOutbox);
    const session = await login(app, u.email!);

    // Same response for unknown accounts.
    await api(app).post("/api/v1/auth/password-reset/request").send({ identifier: "nobody@example.test" }).expect(202);
    await api(app).post("/api/v1/auth/password-reset/request").send({ identifier: u.email }).expect(202);
    const token = outbox.lastTo(u.email!)!.variables.token!;

    await api(app).post("/api/v1/auth/password-reset/confirm").send({ token, newPassword: "a-brand-new-passphrase" }).expect(204);
    await api(app).post("/api/v1/auth/password-reset/confirm").send({ token, newPassword: "another-passphrase-1" }).expect(401);

    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: session.refreshToken }).expect(401);
    await api(app).post("/api/v1/auth/login").send({ identifier: u.email, password: PASSWORD }).expect(401);
    await api(app).post("/api/v1/auth/login").send({ identifier: u.email, password: "a-brand-new-passphrase" }).expect(200);
  });

  it("rejects an expired reset token", async () => {
    const u = await throwawayUser("reset.expired@example.test");
    await api(app).post("/api/v1/auth/password-reset/request").send({ identifier: u.email }).expect(202);
    const token = app.get(InMemoryOutbox).lastTo(u.email!)!.variables.token!;
    await db.passwordResetToken.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await api(app).post("/api/v1/auth/password-reset/confirm").send({ token, newPassword: "a-brand-new-passphrase" }).expect(401);
  });
});

describe("membership state takes effect immediately", () => {
  it("suspending a member blocks their live access token", async () => {
    const guardian = await login(app, "01911000301");
    await api(app).get("/api/v1/auth/me").set(bearer(guardian.accessToken)).expect(200);

    const ownerB = await login(app, "headmaster@ctg-model.test");
    const m = await fx.membershipOf(fx.b.id, { phone: "01911000301" });
    await api(app).patch(`/api/v1/tenant/members/${m.id}/status`).set(bearer(ownerB.accessToken)).send({ status: "SUSPENDED", reason: "Guardian left the school" }).expect(200);
    const blocked = await api(app).get("/api/v1/auth/me").set(bearer(guardian.accessToken));
    expect(blocked.status).toBeGreaterThanOrEqual(401);

    await api(app).patch(`/api/v1/tenant/members/${m.id}/status`).set(bearer(ownerB.accessToken)).send({ status: "ACTIVE", reason: "Restored for other tests" }).expect(200);
    const audited = await db.auditLog.findMany({ where: { tenantId: fx.b.id, action: "member.status_changed", targetId: m.id } });
    expect(audited.length).toBe(2);
  });
});
