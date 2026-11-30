/** SaaS platform console (SRS 5.2, FR-010 – FR-016, FR-088, §12). */
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, fixtures, login, ownerDb } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let sa: string;
let support: string;
let owner: string;

const P = "/api/v1/platform";

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  [sa, support, owner] = (await Promise.all(["superadmin@shikkhadesk.test", "support@shikkhadesk.test", "principal@dhaka-ideal.test"].map(async (e) => (await login(app, e)).accessToken))) as [string, string, string];
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("post-login: platform staff without a tenant", () => {
  it("a super admin's session has platform permissions and needs no tenant", async () => {
    const s = await login(app, "superadmin@shikkhadesk.test");
    expect(s.activeTenantId).toBeNull();
    const me = await api(app).get("/api/v1/auth/me").set(bearer(s.accessToken)).expect(200);
    expect(me.body.platformRoles).toEqual(["SAAS_SUPER_ADMIN"]);
    expect(me.body.permissions).toEqual(expect.arrayContaining(["platform.tenants.manage", "platform.billing.manage", "platform.audit.read"]));
    // …and no tenant data by role name alone.
    await api(app).get("/api/v1/tenant/students").set(bearer(s.accessToken)).expect(403);
  });
});

describe("dashboard KPIs (§12)", () => {
  it("counts tenants by status, students, subscriptions by plan and recent platform events", async () => {
    const d = await api(app).get(`${P}/dashboard`).set(bearer(sa)).expect(200);
    expect(d.body.tenants.total).toBe(await db.tenant.count());
    expect(d.body.tenants.byStatus.ACTIVE).toBe(await db.tenant.count({ where: { status: "ACTIVE" } }));
    expect(d.body.activeStudents).toBe(await db.student.count({ where: { status: "ACTIVE" } }));
    expect(d.body.subscriptions.byPlan.map((p: { code: string }) => p.code)).toEqual(expect.arrayContaining(["GROWTH", "STARTER"]));
    expect(Array.isArray(d.body.recentEvents)).toBe(true);
    await api(app).get(`${P}/dashboard`).set(bearer(support)).expect(200);
    await api(app).get(`${P}/dashboard`).set(bearer(owner)).expect(403);
  });
});

describe("tenant lifecycle (FR-010)", () => {
  let tenantId: string;

  it("searches and filters tenants with institution, student and plan columns", async () => {
    const all = await api(app).get(`${P}/tenants?search=dhaka`).set(bearer(sa)).expect(200);
    expect(all.body).toHaveLength(1);
    expect(all.body[0]).toMatchObject({ slug: "dhaka-ideal", institutionCount: 1, subscription: { plan: "GROWTH" } });
    expect(all.body[0].activeStudents).toBe(await db.student.count({ where: { tenantId: fx.a.id, status: "ACTIVE" } }));
    const trial = await api(app).get(`${P}/tenants?status=TRIAL`).set(bearer(sa)).expect(200);
    expect(trial.body.every((t: { status: string }) => t.status === "TRIAL")).toBe(true);
  });

  it("the wizard provisions tenant + institution + campus + owner in one go, with a one-time password", async () => {
    const res = await api(app).post(`${P}/tenants`).set(bearer(sa)).send({
      name: "Rajshahi Riverside School", slug: "rajshahi-riverside", planCode: "STARTER", defaultLocale: "en",
      owner: { identifier: "head@rajshahi-riverside.test", fullName: "Shirin Akter", issueTemporaryPassword: true },
      institution: { code: "RRS", name: "Rajshahi Riverside School", nameBn: "রাজশাহী রিভারসাইড স্কুল", type: "SCHOOL", eiin: "126543", campus: { code: "MAIN", name: "Main Campus" } },
    }).expect(201);
    tenantId = res.body.id;
    expect(res.body.temporaryPassword).toMatch(/^[A-Za-z0-9]{16}$/);
    expect(res.body.owner).toEqual({ existingAccount: false, activated: true });
    expect(await db.institution.count({ where: { tenantId, code: "RRS" } })).toBe(1);
    expect(await db.campus.count({ where: { tenantId, code: "MAIN" } })).toBe(1);
    expect(await db.auditLog.count({ where: { tenantId, action: "tenant.created_by_platform" } })).toBe(1);
    // The password is never stored in clear or logged.
    expect(JSON.stringify(await db.auditLog.findMany({ where: { tenantId } }))).not.toContain(res.body.temporaryPassword);

    const ownerSession = await login(app, "head@rajshahi-riverside.test", { password: res.body.temporaryPassword });
    expect(ownerSession.activeTenantId).toBe(tenantId);
    const inst = await api(app).get("/api/v1/tenant/institutions").set(bearer(ownerSession.accessToken)).expect(200);
    expect(inst.body.map((i: { code: string }) => i.code)).toEqual(["RRS"]);

    // A bad institution code rolls the whole thing back (no half-made tenant).
    await api(app).post(`${P}/tenants`).set(bearer(sa)).send({ name: "Broken", slug: "broken-one", planCode: "STARTER", owner: { identifier: "x@broken.test", fullName: "X Y" }, institution: { code: "!", name: "B", campus: { code: "M", name: "M" } } }).expect(400);
    expect(await db.tenant.findUnique({ where: { slug: "broken-one" } })).toBeNull();
  });

  it("enforces the lifecycle with a mandatory reason, and audits every move", async () => {
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(sa)).send({ status: "ACTIVE" }).expect(400);
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(support)).send({ status: "ACTIVE", reason: "Payment received" }).expect(403);
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(sa)).send({ status: "ACTIVE", reason: "Payment received" }).expect(200);
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(sa)).send({ status: "ACTIVE", reason: "Again please" }).expect(409);
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(sa)).send({ status: "ARCHIVED", reason: "School closed" }).expect(200);
    await api(app).patch(`${P}/tenants/${tenantId}/status`).set(bearer(sa)).send({ status: "ACTIVE", reason: "Reopen attempt" }).expect(409); // ARCHIVED is final
    const moves = await db.auditLog.findMany({ where: { tenantId, action: "tenant.status_changed" }, orderBy: { occurredAt: "asc" } });
    expect(moves.map((m) => (m.metadata as { to: string }).to)).toEqual(["ACTIVE", "ARCHIVED"]);
    expect((moves[1]!.metadata as { reason: string }).reason).toBe("School closed");
  });
});

describe("plans, subscriptions & SaaS invoices (FR-011 – FR-016, BR-008)", () => {
  let subscriptionId: string;
  let billingTenantId: string;

  it("platform admins create and edit plans; edits can re-apply entitlements to live subscriptions", async () => {
    await api(app).post(`${P}/plans`).set(bearer(support)).send({ code: "NOPE", name: "Nope", priceMinor: "100", entitlements: { maxStudents: 1, maxCampuses: 1, features: [] } }).expect(403);
    await api(app).post(`${P}/plans`).set(bearer(sa)).send({ code: "PRO_USD", name: "Pro (USD)", priceMinor: "-5", entitlements: { maxStudents: 1, maxCampuses: 1, features: [] } }).expect(400);
    const created = await api(app).post(`${P}/plans`).set(bearer(sa)).send({ code: "PRO_USD", name: "Pro (USD)", priceMinor: "120000", currency: "USD", billingInterval: "MONTHLY", entitlements: { maxStudents: 800, maxCampuses: 3, features: ["attendance", "exams", "fees", "portals"] } }).expect(201);
    expect(created.body).toMatchObject({ code: "PRO_USD", currency: "USD", priceMinor: "120000" });
    await api(app).post(`${P}/plans`).set(bearer(sa)).send({ code: "PRO_USD", name: "Dup", priceMinor: "1", entitlements: { maxStudents: 1, maxCampuses: 1, features: [] } }).expect(409);

    // Own plan + own tenant: nothing here touches the shared seed tenants.
    const pilot = await api(app).post(`${P}/plans`).set(bearer(sa)).send({ code: "PILOT", name: "Pilot", priceMinor: "1200000", entitlements: { maxStudents: 300, maxCampuses: 1, features: ["attendance"] } }).expect(201);
    const t = await api(app).post(`${P}/tenants`).set(bearer(sa)).send({ name: "Billing Test School", slug: "billing-test", planCode: "PILOT", owner: { identifier: "owner@billing-test.test", fullName: "Bill Ing" } }).expect(201);
    billingTenantId = t.body.id;
    const sub = await db.subscription.findFirstOrThrow({ where: { tenantId: t.body.id } });
    subscriptionId = sub.id;
    const edited = await api(app).patch(`${P}/plans/${pilot.body.id}`).set(bearer(sa)).send({ entitlements: { maxStudents: 350, maxCampuses: 1, features: ["attendance", "exams", "fees", "timetable"] }, applyToExisting: true }).expect(200);
    expect(edited.body.appliedToSubscriptions).toBe(1);
    expect((await db.subscriptionEntitlement.findFirstOrThrow({ where: { subscriptionId, featureKey: "max_students", source: "PLAN" } })).limitValue).toBe(350);
    expect(await db.subscriptionEntitlement.count({ where: { subscriptionId, featureKey: "feature.timetable" } })).toBe(1);
  });

  it("changes a tenant's plan, renewal, trial and grace dates — with a reason, audited", async () => {
    await api(app).patch(`${P}/subscriptions/${subscriptionId}`).set(bearer(sa)).send({ planCode: "GROWTH" }).expect(400);
    await api(app).patch(`${P}/subscriptions/${subscriptionId}`).set(bearer(support)).send({ planCode: "GROWTH", reason: "Upgrade" }).expect(403);
    await api(app).patch(`${P}/subscriptions/${subscriptionId}`).set(bearer(sa)).send({ status: "GRACE", reason: "Missed renewal" }).expect(400);
    const up = await api(app).patch(`${P}/subscriptions/${subscriptionId}`).set(bearer(sa)).send({ planCode: "GROWTH", status: "ACTIVE", currentPeriodEnd: "2027-12-31", trialEndsAt: null, reason: "Upgraded after demo" }).expect(200);
    expect(up.body).toMatchObject({ plan: "GROWTH", status: "ACTIVE", trialEndsAt: null });
    expect((await db.subscriptionEntitlement.findFirstOrThrow({ where: { subscriptionId, featureKey: "max_students", source: "PLAN" } })).limitValue).toBe(2000);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "subscription.updated", targetId: subscriptionId }, orderBy: { occurredAt: "desc" } });
    expect(log.metadata).toMatchObject({ reason: "Upgraded after demo", from: { plan: "PILOT" }, to: { plan: "GROWTH" } });
    const list = await api(app).get(`${P}/subscriptions`).set(bearer(support)).expect(403);
    void list;
    const subs = await api(app).get(`${P}/subscriptions`).set(bearer(sa)).expect(200);
    expect(subs.body.find((s: { id: string }) => s.id === subscriptionId).seats.limit).toBe(2000);
  });

  it("records SaaS invoices with their own numbering and lifecycle — never touching student fees", async () => {
    const studentPayments = await db.payment.count();
    const feeInvoices = await db.invoice.count();
    const inv = await api(app).post(`${P}/invoices`).set(bearer(sa)).send({ subscriptionId, periodStart: "2027-01-01", periodEnd: "2027-12-31", taxMinor: "150000", dueDate: "2027-01-15" }).expect(201);
    expect(inv.body).toMatchObject({ status: "OPEN", number: expect.stringMatching(/^SINV-\d{4}-\d{6}$/), currency: "BDT" });
    const growth = await db.subscriptionPlan.findUniqueOrThrow({ where: { code: "GROWTH" } });
    expect(BigInt(inv.body.totalMinor)).toBe(growth.priceMinor + 150000n);
    const second = await api(app).post(`${P}/invoices`).set(bearer(sa)).send({ subscriptionId, periodStart: "2028-01-01", periodEnd: "2028-12-31", dueDate: "2028-01-15", issue: false }).expect(201);
    expect(second.body.number).not.toBe(inv.body.number);
    expect(second.body.status).toBe("DRAFT");

    await api(app).post(`${P}/invoices/${inv.body.id}/actions`).set(bearer(support)).send({ action: "pay", providerRef: "BANK-1" }).expect(403);
    const results = await Promise.all([1, 2].map(() => api(app).post(`${P}/invoices/${inv.body.id}/actions`).set(bearer(sa)).send({ action: "pay", providerRef: "BANK-TT-2027-01" })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await api(app).post(`${P}/invoices/${inv.body.id}/actions`).set(bearer(sa)).send({ action: "void", reason: "Mistake" }).expect(409);
    await api(app).post(`${P}/invoices/${second.body.id}/actions`).set(bearer(sa)).send({ action: "void", reason: "Duplicate draft" }).expect(200);
    const list = await api(app).get(`${P}/invoices?tenantId=${billingTenantId}`).set(bearer(sa)).expect(200);
    expect(list.body.find((i: { id: string }) => i.id === inv.body.id)).toMatchObject({ status: "PAID", providerRef: "BANK-TT-2027-01" });
    // BR-008: SaaS billing lives in its own tables.
    expect(await db.payment.count()).toBe(studentPayments);
    expect(await db.invoice.count()).toBe(feeInvoices);
  });
});

describe("controlled support access (FR-088)", () => {
  it("operators request; only another super admin approves; access is time-bound, read-only and audited", async () => {
    const before = await api(app).get(`${P}/tenants/${fx.a.id}`).set(bearer(support)).expect(200);
    expect(before.body.support).toBeNull();
    expect(before.body.supportAccess).toBeNull();

    await api(app).post(`${P}/support-access`).set(bearer(support)).send({ tenantId: fx.a.id, reason: "short", durationMinutes: 60 }).expect(400);
    await api(app).post(`${P}/support-access`).set(bearer(support)).send({ tenantId: fx.a.id, reason: "Principal reports missing attendance", durationMinutes: 999 }).expect(400);
    const req = await api(app).post(`${P}/support-access`).set(bearer(support)).send({ tenantId: fx.a.id, reason: "Principal reports missing attendance", durationMinutes: 30 }).expect(201);
    expect(req.body.status).toBe("PENDING");
    await api(app).post(`${P}/support-access`).set(bearer(support)).send({ tenantId: fx.a.id, reason: "Second request meanwhile", durationMinutes: 30 }).expect(409);
    await api(app).post(`${P}/support-access/${req.body.id}/approve`).set(bearer(support)).send({}).expect(403);
    await api(app).post(`${P}/support-access/${req.body.id}/approve`).set(bearer(owner)).send({}).expect(403);

    const ok = await api(app).post(`${P}/support-access/${req.body.id}/approve`).set(bearer(sa)).send({ reason: "Ticket #4411" }).expect(200);
    expect(ok.body.status).toBe("ACTIVE");
    expect(new Date(ok.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(30 * 60_000);
    await api(app).post(`${P}/support-access/${req.body.id}/deny`).set(bearer(sa)).send({}).expect(409);

    const during = await api(app).get(`${P}/tenants/${fx.a.id}`).set(bearer(support)).expect(200);
    expect(during.body.support.members.length).toBeGreaterThan(0);
    expect(during.body.support.audit.length).toBeGreaterThan(0);
    // The grant is personal: the super admin who approved it doesn't get the data from it.
    expect((await api(app).get(`${P}/tenants/${fx.a.id}`).set(bearer(sa)).expect(200)).body.support).toBeNull();
    const trail = await db.auditLog.findMany({ where: { tenantId: fx.a.id, action: { startsWith: "support.access." } }, orderBy: { occurredAt: "asc" } });
    expect(trail.map((t) => t.action)).toEqual(expect.arrayContaining(["support.access.requested", "support.access.granted", "support.access.viewed"]));

    await api(app).post(`${P}/support-access/${req.body.id}/revoke`).set(bearer(support)).expect(200);
    expect((await api(app).get(`${P}/tenants/${fx.a.id}`).set(bearer(support)).expect(200)).body.support).toBeNull();
    // Decisions are final in the database too.
    await expect(db.supportAccessGrant.update({ where: { id: req.body.id }, data: { status: "ACTIVE" } })).rejects.toThrow(/final|cannot move/);
  });

  it("a super admin's own request is self-approved but recorded; expired windows grant nothing", async () => {
    const own = await api(app).post(`${P}/support-access`).set(bearer(sa)).send({ tenantId: fx.b.id, reason: "Investigating a billing dispute", durationMinutes: 15 }).expect(201);
    expect(own.body).toMatchObject({ status: "ACTIVE", decisionNote: "Self-approved (super admin)" });
    expect((await api(app).get(`${P}/tenants/${fx.b.id}`).set(bearer(sa)).expect(200)).body.support).not.toBeNull();
    // Simulate the clock passing: the window closes by itself.
    await db.$executeRaw`UPDATE support_access_grants SET decided_at = now() - interval '1 hour', expires_at = now() - interval '45 minutes' WHERE id = ${own.body.id}::uuid`;
    expect((await api(app).get(`${P}/tenants/${fx.b.id}`).set(bearer(sa)).expect(200)).body.support).toBeNull();
    const list = await api(app).get(`${P}/support-access`).set(bearer(sa)).expect(200);
    expect(list.body.find((g: { id: string }) => g.id === own.body.id).status).toBe("EXPIRED");
    // Operators only see their own requests.
    const mine = await api(app).get(`${P}/support-access`).set(bearer(support)).expect(200);
    expect(mine.body.every((g: { requestedBy: string }) => g.requestedBy === "Support Operator")).toBe(true);
  });
});

describe("platform audit log", () => {
  it("lists platform-wide administrative and security events with filters; tenants can't read it", async () => {
    const res = await api(app).get(`${P}/audit-logs?scope=platform&action=tenant.status_changed`).set(bearer(sa)).expect(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(res.body.items.every((i: { action: string }) => i.action.includes("tenant.status_changed"))).toBe(true);
    expect(res.body.items[0]).toMatchObject({ actorType: "PLATFORM_USER", actor: "Platform Super Admin" });
    const tenantOnly = await api(app).get(`${P}/audit-logs?tenantId=${fx.a.id}&pageSize=10`).set(bearer(sa)).expect(200);
    expect(tenantOnly.body.items.every((i: { tenant: { slug: string } | null }) => i.tenant?.slug === "dhaka-ideal")).toBe(true);
    await api(app).get(`${P}/audit-logs`).set(bearer(support)).expect(403);
    await api(app).get(`${P}/audit-logs`).set(bearer(owner)).expect(403);
  });
});
