/**
 * Phase 8 — rooms & bell schedule (FR-044/045), portal invitations (FR-003/029/030),
 * portal online payment (FR-069, BR-009, BR-010), SMS / push delivery (FR-072, FR-074).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { normalizeBdPhone } from "@shikkhadesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SandboxChannels } from "../src/communication/channels.js";
import { SandboxGateway } from "../src/finance/gateway/sandbox.gateway.js";
import { api, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let teacher: string;
let ctgOwner: string;
let ctgAdmissions: string;
let guardian: { token: string; userId: string; phone: string; childIds: string[] };

const T = "/api/v1/tenant";
const P = "/api/v1/public";
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

async function eventually<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 250));
  }
}

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  await ensureTeacher(db, PURE_TEACHER);
  [owner, teacher, ctgOwner] = (await Promise.all(
    ["principal@dhaka-ideal.test", PURE_TEACHER.email, "headmaster@ctg-model.test"].map(async (e) => (await login(app, e)).accessToken),
  )) as [string, string, string];
  ctgAdmissions = (await login(app, "01811000201")).accessToken;
  const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } }, include: { students: true } });
  guardian = { token: (await login(app, g.phone)).accessToken, userId: g.userId!, phone: g.phone, childIds: g.students.map((s) => s.studentId) };
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

// ════════════════════════════════════════════════════════════════════════════════
describe("rooms & bell schedule (FR-044, FR-045)", () => {
  it("creates, edits and deactivates rooms; an inactive room can't be booked", async () => {
    const created = await api(app).post(`${T}/timetable/rooms`).set(bearer(owner)).send({ campusId: fx.motijheel.id, code: `LAB${Date.now() % 10000}`, name: "Physics lab", capacity: 30, type: "LAB" }).expect(201);
    expect(created.body).toMatchObject({ type: "LAB", isActive: true });
    const id = created.body.id as string;
    await api(app).patch(`${T}/timetable/rooms/${id}`).set(bearer(teacher)).send({ name: "x" }).expect(403);
    await api(app).patch(`${T}/timetable/rooms/${id}`).set(bearer(ctgOwner)).send({ name: "x" }).expect(404);
    await api(app).patch(`${T}/timetable/rooms/${id}`).set(bearer(owner)).send({}).expect(400);
    const edited = await api(app).patch(`${T}/timetable/rooms/${id}`).set(bearer(owner)).send({ name: "Physics & chemistry lab", capacity: 36 }).expect(200);
    expect(edited.body).toMatchObject({ name: "Physics & chemistry lab", capacity: 36 });
    await api(app).patch(`${T}/timetable/rooms/${id}`).set(bearer(owner)).send({ isActive: false }).expect(200);
    const active = await api(app).get(`${T}/timetable/rooms?active=true`).set(bearer(owner)).expect(200);
    expect(active.body.map((r: { id: string }) => r.id)).not.toContain(id);
    const all = await api(app).get(`${T}/timetable/rooms`).set(bearer(owner)).expect(200);
    expect(all.body.find((r: { id: string }) => r.id === id)).toMatchObject({ isActive: false });

    // Booking the inactive room in the routine is refused.
    const e = await db.timetableEntry.findFirstOrThrow({ where: { tenantId: fx.a.id, section: { campusId: fx.motijheel.id } }, orderBy: [{ sectionId: "asc" }, { dayOfWeek: "asc" }, { period: "asc" }] });
    await api(app).put(`${T}/timetable/entries`).set(bearer(owner))
      .send({ academicYearId: e.academicYearId, sectionId: e.sectionId, dayOfWeek: e.dayOfWeek, period: e.period, subjectId: e.subjectId, teacherId: e.teacherId, roomId: id })
      .expect(400);
    expect(await db.auditLog.count({ where: { action: "timetable.room_deactivated", targetId: id } })).toBe(1);
  });

  it("refuses bell-schedule edits that would strand classes or overlap; allows safe edits", async () => {
    const periods = (await api(app).get(`${T}/timetable/periods?institutionId=${fx.dic.id}`).set(bearer(owner)).expect(200)).body as { number: number; label: string | null; startTime: string; endTime: string; isBreak: boolean }[];
    const used = await db.timetableEntry.findFirstOrThrow({ where: { tenantId: fx.a.id, section: { class: { institutionId: fx.dic.id } } } });
    const rows = periods.map(({ number, label, startTime, endTime, isBreak }) => ({ number, label, startTime, endTime, isBreak }));
    // Removing a period that has classes → 409 naming it.
    const without = await api(app).put(`${T}/timetable/periods`).set(bearer(owner)).send({ institutionId: fx.dic.id, periods: rows.filter((r) => r.number !== used.period) }).expect(409);
    expect(without.body.error.message).toMatch(new RegExp(`Period ${used.period} still has`));
    // Turning it into a break → 409 as well.
    await api(app).put(`${T}/timetable/periods`).set(bearer(owner)).send({ institutionId: fx.dic.id, periods: rows.map((r) => (r.number === used.period ? { ...r, isBreak: true } : r)) }).expect(409);
    // Overlapping times → 400.
    const overlap = rows.map((r, i) => (i === 1 ? { ...r, startTime: rows[0]!.startTime } : r));
    await api(app).put(`${T}/timetable/periods`).set(bearer(owner)).send({ institutionId: fx.dic.id, periods: overlap }).expect(400);
    // Relabelling is fine and visible to the builder immediately.
    const relabelled = rows.map((r) => (r.number === 1 ? { ...r, label: "Assembly + P1" } : r));
    await api(app).put(`${T}/timetable/periods`).set(bearer(owner)).send({ institutionId: fx.dic.id, periods: relabelled }).expect(200);
    const routine = await api(app).get(`${T}/timetable/sections/${used.sectionId}?academicYearId=${used.academicYearId}`).set(bearer(owner)).expect(200);
    expect(routine.body.periods.find((p: { number: number }) => p.number === 1).label).toBe("Assembly + P1");
    await api(app).put(`${T}/timetable/periods`).set(bearer(teacher)).send({ institutionId: fx.dic.id, periods: rows }).expect(403);
    await api(app).put(`${T}/timetable/periods`).set(bearer(owner)).send({ institutionId: fx.dic.id, periods: rows }).expect(200);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("portal invitations (FR-003, FR-029, FR-030)", () => {
  let studentId: string;

  beforeAll(async () => {
    studentId = (await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: null, institutionId: fx.dic.id, enrollments: { some: { status: "ACTIVE" } } }, orderBy: { studentNo: "desc" } })).id;
  });

  it("only staff with student.manage in scope can invite; existing logins can't be re-invited", async () => {
    await api(app).post(`${T}/students/${studentId}/invitations`).set(bearer(teacher)).send({}).expect(403);
    await api(app).post(`${T}/students/${studentId}/invitations`).set(bearer(ctgOwner)).send({}).expect(404);
    const linked = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } } });
    await api(app).post(`${T}/students/${linked.id}/invitations`).set(bearer(owner)).send({}).expect(409);
  });

  it("issues a single-use, time-limited link whose token is stored only as a hash", async () => {
    const res = await api(app).post(`${T}/students/${studentId}/invitations`).set(bearer(owner)).send({ expiresInDays: 3 }).expect(201);
    expect(res.body.url).toMatch(/\/accept-invite\?token=[A-Za-z0-9_-]{43}$/);
    const token = res.body.code as string;
    const row = await db.portalInvitation.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(row.tokenHash).toBe(sha256(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeCloseTo(3 * 86_400_000, -5);

    const preview = await api(app).get(`${P}/invitations/${token}`).expect(200);
    expect(preview.body).toMatchObject({ status: "VALID", kind: "STUDENT", school: "Dhaka Ideal College" });
    const full = (await db.student.findUniqueOrThrow({ where: { id: studentId } })).fullName;
    expect(preview.body.name).not.toBe(full); // masked: "First L."

    // A newer invitation for the same record kills the old link.
    const again = await api(app).post(`${T}/students/${studentId}/invitations`).set(bearer(owner)).send({}).expect(201);
    expect((await api(app).get(`${P}/invitations/${token}`).expect(200)).body.status).toBe("REVOKED");
    await api(app).post(`${P}/invitations/${token}/accept`).send({ mode: "register", fullName: "New Student", identifier: "01799000111", password: "a-long-password-1" }).expect(409);

    // Registering through the live link: one success under concurrency, then the link is dead.
    const t2 = again.body.code as string;
    const phone = `0179${String(Date.now()).slice(-7)}`;
    const results = await Promise.all([1, 2, 3].map(() => api(app).post(`${P}/invitations/${t2}/accept`).send({ mode: "register", fullName: "Portal Student", identifier: phone, password: "a-long-password-1" })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const ok = results.find((r) => r.status === 200)!;
    expect(ok.body).toMatchObject({ activeTenantId: fx.a.id, accessToken: expect.any(String) });
    const me = await api(app).get(`${T}/portal/me`).set(bearer(ok.body.accessToken)).expect(200);
    expect(me.body.children.map((c: { id: string }) => c.id)).toEqual([studentId]);
    expect((await db.student.findUniqueOrThrow({ where: { id: studentId } })).userId).toBe(ok.body.user.id);
    await api(app).post(`${P}/invitations/${t2}/accept`).send({ mode: "signin", identifier: phone, password: "a-long-password-1" }).expect(409);
    expect(await db.auditLog.count({ where: { action: "portal.invitation_accepted", targetId: studentId } })).toBe(1);
    // The new login is a STUDENT in this tenant only — no staff screens.
    await api(app).get(`${T}/finance/payments`).set(bearer(ok.body.accessToken)).expect(403);
  });

  it("an existing account signs in to accept (wrong password changes nothing); expired & bogus links fail", async () => {
    const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.b.id, userId: null, students: { some: {} } } });
    const inv = await api(app).post(`${T}/guardians/${g.id}/invitations`).set(bearer(ctgOwner)).send({}).expect(201);
    const token = inv.body.code as string;
    // Rahima already has a login (teacher in both tenants) — wrong password first.
    await api(app).post(`${P}/invitations/${token}/accept`).send({ mode: "signin", identifier: "rahima.akter@example.test", password: "definitely-wrong" }).expect(401);
    expect((await db.portalInvitation.findUniqueOrThrow({ where: { id: inv.body.id } })).usedAt).toBeNull();
    const okRes = await api(app).post(`${P}/invitations/${token}/accept`).send({ mode: "signin", identifier: "rahima.akter@example.test", password: "ShikkhaDesk@2026!" });
    if (okRes.status !== 200) throw new Error(JSON.stringify(okRes.body));
    const ok = okRes;
    expect(ok.body.activeTenantId).toBe(fx.b.id);
    expect((await db.guardian.findUniqueOrThrow({ where: { id: g.id } })).userId).toBe(ok.body.user.id);
    const roles = await db.membershipRole.findMany({ where: { tenantId: fx.b.id, membership: { userId: ok.body.user.id } }, include: { role: true } });
    expect(roles.map((r) => r.role.key)).toContain("GUARDIAN");

    // Expired (inserted directly, as if created 10 days ago with a 7-day expiry).
    const expired = randomBytes(32).toString("base64url");
    const other = await db.student.findFirstOrThrow({ where: { tenantId: fx.b.id, userId: null } });
    await db.portalInvitation.create({ data: { tenantId: fx.b.id, kind: "STUDENT", studentId: other.id, tokenHash: sha256(expired), createdAt: new Date(Date.now() - 10 * 86_400_000), expiresAt: new Date(Date.now() - 3 * 86_400_000), createdById: ok.body.user.id } });
    expect((await api(app).get(`${P}/invitations/${expired}`).expect(200)).body).toMatchObject({ status: "EXPIRED", name: "" });
    await api(app).post(`${P}/invitations/${expired}/accept`).send({ mode: "register", fullName: "Late Person", identifier: "01799000222", password: "a-long-password-1" }).expect(409);
    expect(await db.user.findUnique({ where: { phone: "01799000222" } })).toBeNull();

    await api(app).get(`${P}/invitations/${randomBytes(32).toString("base64url")}`).expect(404);
    await api(app).get(`${P}/invitations/not-a-token`).expect(400);
    // Used / revoked invitations are frozen in the database too.
    await expect(db.portalInvitation.update({ where: { id: inv.body.id }, data: { usedAt: null, usedById: null } })).rejects.toThrow(/already used or revoked/);
  });

  it("revocation works and is audited; staff see portal access status", async () => {
    const s = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: null, institutionId: fx.dic.id }, orderBy: { studentNo: "asc" } });
    const inv = await api(app).post(`${T}/students/${s.id}/invitations`).set(bearer(owner)).send({ sendEmail: true }).expect(201);
    const access = await api(app).get(`${T}/students/${s.id}/portal-access`).set(bearer(owner)).expect(200);
    expect(access.body.student).toMatchObject({ hasLogin: false, invitation: { status: "OPEN" } });
    expect(access.body.guardians.length).toBeGreaterThan(0);
    await api(app).post(`${T}/invitations/${inv.body.id}/revoke`).set(bearer(owner)).expect(200);
    await api(app).post(`${T}/invitations/${inv.body.id}/revoke`).set(bearer(owner)).expect(409);
    expect((await api(app).get(`${P}/invitations/${inv.body.code}`).expect(200)).body.status).toBe("REVOKED");
    expect(await db.auditLog.count({ where: { action: "portal.invitation_revoked", targetId: inv.body.id } })).toBe(1);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("portal online payment (FR-069, BR-009, BR-010)", () => {
  let invoice: { id: string; due: bigint; studentId: string };

  beforeAll(async () => {
    const inv = await db.invoice.findFirstOrThrow({ where: { studentId: { in: guardian.childIds }, status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, orderBy: { dueDate: "asc" } });
    invoice = { id: inv.id, due: inv.subtotalMinor - inv.discountMinor - inv.paidMinor, studentId: inv.studentId };
  });

  it("Pay now is idempotent per key, and only for the guardian's own children", async () => {
    const key = randomUUID();
    const a = await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: key, invoiceId: invoice.id }).expect(201);
    expect(a.body).toMatchObject({ status: "PENDING", redirectUrl: expect.stringContaining("/public/gateway/sandbox/checkout/") });
    const b = await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: key, invoiceId: invoice.id }).expect(201);
    expect(b.body.paymentId).toBe(a.body.paymentId);
    await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: key, invoiceId: invoice.id, amountMinor: "100" }).expect(409);
    await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: randomUUID(), invoiceId: invoice.id, amountMinor: String(invoice.due + 1n) }).expect(400);
    const stranger = await db.invoice.findFirstOrThrow({ where: { tenantId: fx.a.id, studentId: { notIn: guardian.childIds }, status: { in: ["ISSUED", "PARTIALLY_PAID"] } } });
    await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: randomUUID(), invoiceId: stranger.id }).expect(404);
    await api(app).post(`${T}/portal/payments`).set(bearer(owner)).send({ idempotencyKey: randomUUID(), invoiceId: invoice.id }).expect(403);
  });

  it("the success redirect confirms nothing; only a signed, verified webhook does — exactly once", async () => {
    const start = await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: randomUUID(), invoiceId: invoice.id }).expect(201);
    const paymentId = start.body.paymentId as string;
    const sandbox = app.get(SandboxGateway);

    // The payer's browser lands on /payment/success — the ledger still says PENDING.
    expect((await api(app).get(`${T}/portal/payments/${paymentId}`).set(bearer(guardian.token)).expect(200)).body).toMatchObject({ status: "PENDING", receiptNumber: null });

    const done = sandbox.complete(paymentId, "SUCCESS")!;
    // Forged signature → rejected, nothing changes.
    await api(app).post(`${P}/gateway/sandbox/webhook`).set("x-gateway-signature", "0".repeat(64)).send({ ...done.event, amountMinor: done.event.amountMinor.toString() }).expect(401);
    // Correctly signed but tampered amount → the server-side verify disagrees.
    const tampered = { ...done.event, amountMinor: done.event.amountMinor + 1n };
    await api(app).post(`${P}/gateway/sandbox/webhook`).set("x-gateway-signature", sandbox.sign(tampered)).send({ ...tampered, amountMinor: tampered.amountMinor.toString() }).expect(409);
    expect((await db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status).toBe("PENDING");

    // The genuine webhook confirms, allocates and issues a receipt…
    const body = { ...done.event, amountMinor: done.event.amountMinor.toString() };
    const first = await api(app).post(`${P}/gateway/sandbox/webhook`).set("x-gateway-signature", done.signature).send(body).expect(200);
    expect(first.body).toMatchObject({ paymentStatus: "CONFIRMED" });
    // …and replays (provider retries) are acknowledged without crediting twice.
    const replays = await Promise.all([1, 2, 3].map(() => api(app).post(`${P}/gateway/sandbox/webhook`).set("x-gateway-signature", done.signature).send(body)));
    for (const r of replays) expect(r.status).toBe(200);
    const pay = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { allocations: true, receipt: true } });
    expect(pay.status).toBe("CONFIRMED");
    expect(pay.allocations.reduce((s, x) => s + x.amountMinor, 0n)).toBe(pay.amountMinor);
    expect(await db.receipt.count({ where: { paymentId } })).toBe(1);
    expect(await db.payment.count({ where: { providerTxnId: done.event.providerTxnId } })).toBe(1);

    const status = await api(app).get(`${T}/portal/payments/${paymentId}`).set(bearer(guardian.token)).expect(200);
    expect(status.body).toMatchObject({ status: "CONFIRMED", receiptNumber: pay.receipt!.number });
    const pdf = await api(app).get(`${T}/portal/receipts/${paymentId}/receipt.pdf`).set(bearer(guardian.token)).expect(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(inv.paidMinor).toBeGreaterThan(0n);
  });

  it("the hosted sandbox checkout redirects back to /payment/success after the webhook", async () => {
    const inv = await db.invoice.findFirst({ where: { studentId: { in: guardian.childIds }, status: { in: ["ISSUED", "PARTIALLY_PAID"] } } });
    if (!inv) return; // everything already paid by the previous test
    const start = await api(app).post(`${T}/portal/payments`).set(bearer(guardian.token)).send({ idempotencyKey: randomUUID(), invoiceId: inv.id, amountMinor: "100" }).expect(201);
    const res = await api(app).post(`${P}/gateway/sandbox/checkout/${start.body.paymentId}/pay`).expect(303);
    expect(res.headers.location).toMatch(new RegExp(`/payment/success\\?payment=${start.body.paymentId}$`));
    expect((await db.payment.findUniqueOrThrow({ where: { id: start.body.paymentId } })).status).toBe("CONFIRMED");
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("SMS & push delivery (FR-072, FR-074)", () => {
  let deviceId: string;
  const token = `fcm-${randomBytes(24).toString("hex")}`;

  it("users register and revoke their OWN push devices; tokens are never echoed back", async () => {
    const reg = await api(app).post(`${T}/notifications/devices`).set(bearer(guardian.token)).send({ platform: "ANDROID", token, label: "Pixel" }).expect(201);
    deviceId = reg.body.id;
    expect(JSON.stringify(reg.body)).not.toContain(token);
    expect(reg.body.tokenHint).toBe(`…${token.slice(-6)}`);
    // Idempotent re-registration.
    expect((await api(app).post(`${T}/notifications/devices`).set(bearer(guardian.token)).send({ platform: "ANDROID", token }).expect(201)).body.id).toBe(deviceId);
    expect((await api(app).get(`${T}/notifications/devices`).set(bearer(owner)).expect(200)).body).toEqual([]);
    await api(app).delete(`${T}/notifications/devices/${deviceId}`).set(bearer(owner)).expect(404);
    await api(app).post(`${T}/notifications/devices`).set(bearer(guardian.token)).send({ platform: "ANDROID", token: "short" }).expect(400);
  });

  it("announcements go out by SMS (+880) and push per tenant policy, title only, logged per channel", async () => {
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({ smsAnnouncements: true, pushNotifications: true }).expect(200);
    SandboxChannels.sent.length = 0;
    const title = `Phase 8 notice ${Date.now()}`;
    const secretBody = "Fee waiver list for Class 10 is attached at the office.";
    const pub = await api(app).post(`${T}/announcements`).set(bearer(owner)).send({ institutionId: fx.dic.id, title, body: secretBody, audience: "GUARDIANS" }).expect(201);
    const key = `announcement:${pub.body.id}:${guardian.userId}`;
    const sms = await eventually(() => db.deliveryAttempt.findFirst({ where: { tenantId: fx.a.id, dedupeKey: key, channel: "SMS", status: "SENT" } }));
    expect(sms.recipientMasked).toBe(`+88*****${guardian.phone.slice(-3)}`);
    expect(sms.providerMessageId).toMatch(/^sandbox-sms-/);
    const push = await eventually(() => db.deliveryAttempt.findFirst({ where: { tenantId: fx.a.id, dedupeKey: `${key}:${deviceId}`, channel: "PUSH", status: "SENT" } }));
    expect(push.recipientMasked).toBe(`token…${token.slice(-6)}`);
    const toGuardian = SandboxChannels.sent.filter((m) => m.to === normalizeBdPhone(guardian.phone) || m.to === token);
    expect(toGuardian.map((m) => m.channel).sort()).toEqual(["PUSH", "SMS"]);
    for (const m of SandboxChannels.sent) {
      expect(m.text).not.toContain(secretBody); // FR-074: title only outside the app
      expect(m.title).toBe(title);
    }
    // Only the GUARDIANS audience: no staff phone received it.
    const staffPhones = (await db.user.findMany({ where: { email: { endsWith: "@dhaka-ideal.test" }, phone: { not: null } }, select: { phone: true } })).map((u) => normalizeBdPhone(u.phone));
    expect(SandboxChannels.sent.some((m) => staffPhones.includes(m.to))).toBe(false);
  });

  it("revoked devices and disabled policies send nothing", async () => {
    await api(app).delete(`${T}/notifications/devices/${deviceId}`).set(bearer(guardian.token)).expect(200);
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({ smsAnnouncements: false }).expect(200);
    SandboxChannels.sent.length = 0;
    const pub = await api(app).post(`${T}/announcements`).set(bearer(owner)).send({ institutionId: fx.dic.id, title: `Quiet notice ${Date.now()}`, body: "Nothing to text.", audience: "GUARDIANS" }).expect(201);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await db.deliveryAttempt.count({ where: { dedupeKey: { startsWith: `announcement:${pub.body.id}:` }, status: "SENT" } })).toBe(0);
    expect(SandboxChannels.sent).toHaveLength(0);
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({ pushNotifications: true }).expect(200);
    // Other tenant untouched by all of this.
    expect(await db.deliveryAttempt.count({ where: { tenantId: fx.b.id, kind: "announcement" } })).toBe(0);
    void ctgAdmissions;
  });
});
