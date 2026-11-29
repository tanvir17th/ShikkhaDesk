/**
 * SRS 14.2 scenario 1: "A user belonging to Tenant A cannot read, update, delete, search
 * or export Tenant B records, even by changing IDs in requests" — proven at the HTTP layer
 * AND directly in PostgreSQL as the runtime role (defence in depth, SRS 7.3).
 */
import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, appRolePool, bearer, createApp, fixtures, login, ownerDb } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let ownerA: string;

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  ownerA = (await login(app, "principal@dhaka-ideal.test")).accessToken;
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("HTTP: Tenant A owner vs Tenant B data", () => {
  it("lists only Tenant A members", async () => {
    const res = await api(app).get("/api/v1/tenant/members?pageSize=100").set(bearer(ownerA)).expect(200);
    const expected = await db.membership.count({ where: { tenantId: fx.a.id } });
    expect(res.body.total).toBe(expected);
    const emails = res.body.items.map((m: { user: { email: string | null } }) => m.user.email);
    expect(emails).toContain("principal@dhaka-ideal.test");
    expect(emails).not.toContain("headmaster@ctg-model.test");
  });

  it("cannot read a Tenant B membership by id (404, not 403 — no existence leak)", async () => {
    const bOwner = await fx.membershipOf(fx.b.id, { email: "headmaster@ctg-model.test" });
    const res = await api(app).get(`/api/v1/tenant/members/${bOwner.id}`).set(bearer(ownerA)).expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("cannot update a Tenant B membership by id", async () => {
    const bGuardian = await fx.membershipOf(fx.b.id, { phone: "01911000301" });
    await api(app)
      .patch(`/api/v1/tenant/members/${bGuardian.id}/status`)
      .set(bearer(ownerA))
      .send({ status: "SUSPENDED", reason: "cross-tenant attack" })
      .expect(404);
    expect((await db.membership.findUniqueOrThrow({ where: { id: bGuardian.id } })).status).toBe("ACTIVE");
  });

  it("cannot read a Tenant B campus by id", async () => {
    await api(app).get(`/api/v1/tenant/campuses/${fx.agrabad.id}`).set(bearer(ownerA)).expect(404);
  });

  it("ignores client-supplied tenant ids in headers and query strings (BR-002)", async () => {
    const res = await api(app)
      .get(`/api/v1/tenant/institutions?tenantId=${fx.b.id}`)
      .set(bearer(ownerA))
      .set("x-tenant-id", fx.b.id)
      .expect(200);
    expect(res.body.map((i: { code: string }) => i.code)).toEqual(["DIC"]);
  });

  it("cannot switch into Tenant B without a membership (FR-006)", async () => {
    const res = await api(app).post("/api/v1/auth/switch-tenant").set(bearer(ownerA)).send({ tenantId: fx.b.id }).expect(403);
    expect(res.body.error.code).toBe("MEMBERSHIP_INACTIVE");
  });

  it("rejects a validly-signed token whose tenant claim was forged", async () => {
    const real = await login(app, "principal@dhaka-ideal.test");
    const claims = JSON.parse(Buffer.from(real.accessToken.split(".")[1]!, "base64url").toString());
    const forged = await new JwtService().signAsync(
      { sub: claims.sub, sid: claims.sid, tid: fx.b.id, typ: "access" },
      { secret: process.env.JWT_ACCESS_SECRET!, issuer: process.env.JWT_ISSUER!, audience: process.env.JWT_AUDIENCE!, expiresIn: 300 },
    );
    const res = await api(app).get("/api/v1/tenant/members").set(bearer(forged));
    expect([401, 403]).toContain(res.status);
  });

  it("cannot grant a role scoped to a Tenant B campus", async () => {
    const res = await api(app)
      .post("/api/v1/tenant/members")
      .set(bearer(ownerA))
      .send({ identifier: "cross.campus@example.test", fullName: "Cross Campus", roles: [{ roleKey: "TEACHER", scopeType: "CAMPUS", campusId: fx.agrabad.id }] })
      .expect(400);
    expect(res.body.error.message).toMatch(/Campus not found/);
  });

  it("sees only Tenant A audit events and subscription", async () => {
    const logs = await api(app).get("/api/v1/tenant/audit-logs?pageSize=100").set(bearer(ownerA)).expect(200);
    const tenantIds = await db.auditLog.findMany({ where: { id: { in: logs.body.map((l: { id: string }) => l.id) } }, select: { tenantId: true } });
    expect(tenantIds.length).toBeGreaterThan(0);
    expect(new Set(tenantIds.map((t) => t.tenantId))).toEqual(new Set([fx.a.id]));

    const sub = await api(app).get("/api/v1/tenant/subscription").set(bearer(ownerA)).expect(200);
    expect(sub.body.plan.code).toBe("GROWTH");
    expect(sub.body.invoices.map((i: { number: string }) => i.number)).toEqual(["SD-2026-000001"]);
  });
});

describe("PostgreSQL: runtime role under RLS", () => {
  const pool = appRolePool();
  afterAll(() => pool.end());

  async function asTenant<T>(tenantId: string | null, fn: (c: import("pg").PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (tenantId) await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      const out = await fn(client);
      await client.query("COMMIT");
      return out;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }

  it("sees nothing at all without a tenant context", async () => {
    const r = await asTenant(null, (c) => c.query("SELECT (SELECT count(*) FROM memberships) m, (SELECT count(*) FROM roles) r, (SELECT count(*) FROM users) u, (SELECT count(*) FROM campuses) c"));
    expect(r.rows[0]).toEqual({ m: "0", r: "0", u: "0", c: "0" });
  });

  it("sees only its own tenant's rows even with an unfiltered SELECT", async () => {
    const r = await asTenant(fx.a.id, (c) => c.query("SELECT DISTINCT tenant_id FROM memberships UNION SELECT DISTINCT tenant_id FROM roles UNION SELECT DISTINCT tenant_id FROM campuses"));
    expect(r.rows.map((x) => x.tenant_id)).toEqual([fx.a.id]);
  });

  it("cannot UPDATE or DELETE another tenant's rows (0 rows affected)", async () => {
    const r = await asTenant(fx.a.id, async (c) => {
      const u = await c.query("UPDATE memberships SET status = 'REVOKED' WHERE tenant_id = $1", [fx.b.id]);
      const d = await c.query("DELETE FROM membership_roles WHERE tenant_id = $1", [fx.b.id]);
      return [u.rowCount, d.rowCount];
    });
    expect(r).toEqual([0, 0]);
  });

  it("cannot INSERT a row into another tenant (WITH CHECK)", async () => {
    const user = await db.user.findUniqueOrThrow({ where: { email: "principal@dhaka-ideal.test" } });
    await expect(
      asTenant(fx.a.id, (c) => c.query("INSERT INTO memberships (id, tenant_id, user_id, status, updated_at) VALUES (gen_random_uuid(), $1, $2, 'ACTIVE', now())", [fx.b.id, user.id])),
    ).rejects.toThrow(/row-level security/);
  });

  it("has no privilege on password hashes, refresh tokens or platform roles", async () => {
    await expect(asTenant(fx.a.id, (c) => c.query("SELECT password_hash FROM users"))).rejects.toThrow(/permission denied/);
    await expect(asTenant(fx.a.id, (c) => c.query("SELECT 1 FROM refresh_tokens"))).rejects.toThrow(/permission denied/);
    await expect(asTenant(fx.a.id, (c) => c.query("SELECT 1 FROM platform_role_assignments"))).rejects.toThrow(/permission denied/);
  });

  it("cannot modify the audit log (append-only)", async () => {
    await expect(asTenant(fx.a.id, (c) => c.query("UPDATE audit_logs SET action = 'x'"))).rejects.toThrow(/permission denied/);
    await expect(asTenant(fx.a.id, (c) => c.query("DELETE FROM audit_logs"))).rejects.toThrow(/permission denied/);
  });

  it("does not leak tenant context to the next transaction on a pooled connection", async () => {
    await asTenant(fx.a.id, (c) => c.query("SELECT 1"));
    const r = await asTenant(null, (c) => c.query("SELECT current_setting('app.current_tenant_id', true) AS t, (SELECT count(*) FROM memberships) AS n"));
    expect(r.rows[0].t ?? "").toBe("");
    expect(r.rows[0].n).toBe("0");
  });

  it("forces RLS on every table that has a tenant_id column", async () => {
    const r = await asTenant(null, (c) =>
      c.query(`SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
                 FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
                WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname <> 'refresh_tokens'`),
    );
    expect(r.rows.length).toBeGreaterThanOrEqual(10);
    for (const row of r.rows) expect({ table: row.relname, rls: row.relrowsecurity && row.relforcerowsecurity }).toEqual({ table: row.relname, rls: true });
  });
});

describe("PostgreSQL: structural guarantees (even for the schema owner)", () => {
  it("composite foreign keys make cross-tenant links impossible", async () => {
    const aMembership = await fx.membershipOf(fx.a.id, { email: "accounts@dhaka-ideal.test" });
    const bRole = await db.role.findFirstOrThrow({ where: { tenantId: fx.b.id, key: "TENANT_OWNER" } });
    // Either tenant_id is A (role B not found under A) or B (membership A not found under B).
    for (const tenantId of [fx.a.id, fx.b.id]) {
      await expect(
        db.membershipRole.create({ data: { tenantId, membershipId: aMembership.id, roleId: bRole.id, scopeType: "TENANT" } }),
      ).rejects.toThrow(/Foreign key constraint/i);
    }
  });

  it("tenant_id can never be changed on an existing row", async () => {
    await expect(db.campus.update({ where: { id: fx.mirpur.id }, data: { tenantId: fx.b.id } })).rejects.toThrow();
    expect((await db.campus.findUniqueOrThrow({ where: { id: fx.mirpur.id } })).tenantId).toBe(fx.a.id);
  });

  it("audit log rejects UPDATE and DELETE for every role", async () => {
    const row = await db.auditLog.findFirstOrThrow();
    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "tampered" } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it("role grants must match their scope", async () => {
    const m = await fx.membershipOf(fx.a.id, { email: "accounts@dhaka-ideal.test" });
    const role = await db.role.findFirstOrThrow({ where: { tenantId: fx.a.id, key: "TEACHER" } });
    await expect(
      db.membershipRole.create({ data: { tenantId: fx.a.id, membershipId: m.id, roleId: role.id, scopeType: "CAMPUS" } }),
    ).rejects.toThrow(/membership_roles_scope_consistent/);
  });
});
