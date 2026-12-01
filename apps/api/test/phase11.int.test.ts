/** Phase 11 — students activate and sign in with Full Name + Student ID, no e-mail/mobile (FR-001/002/025). */
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let owner: string, admin: string, ctgOwner: string, accountant: string;
const T = "/api/v1/tenant";
const PW = "student-pass-01";
let n = 0;
const make = (o: { tenant?: "a" | "b"; studentNo?: string; status?: "ACTIVE" | "WITHDRAWN"; fullNameBn?: string } = {}) =>
  db.student.create({
    data: {
      tenantId: o.tenant === "b" ? fx.b.id : fx.a.id, institutionId: o.tenant === "b" ? fx.cms.id : fx.dic.id, studentNo: o.studentNo ?? `ZZ-${Date.now()}-${++n}`,
      fullName: "Nusrat Jahan Mim", fullNameBn: o.fullNameBn ?? null, dateOfBirth: new Date("2010-01-01"), gender: "FEMALE", status: o.status ?? "ACTIVE", admissionDate: new Date("2026-01-01"),
    },
  });
const activate = (body: object) => api(app).post("/api/v1/public/students/activate").send({ password: PW, ...body });
const signIn = (studentId: string, password = PW, school?: string) => api(app).post("/api/v1/auth/student-login").send({ studentId, password, school });
const portal = (token: string) => api(app).get(`${T}/portal/me`).set(bearer(token));
const reset = (token: string, id: string, body: object) => api(app).post(`${T}/students/${id}/account/reset-password`).set(bearer(token)).send(body);
const account = (token: string, id: string) => api(app).get(`${T}/students/${id}/account`).set(bearer(token));

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  [owner, admin, ctgOwner, accountant] = (await Promise.all(["principal@dhaka-ideal.test", "admin@dhaka-ideal.test", "headmaster@ctg-model.test", "accounts@dhaka-ideal.test"].map(async (e) => (await login(app, e)).accessToken))) as [string, string, string, string];
});
afterAll(async () => {
  // Other files look up "the" linked student: leave the seeded one as the only one.
  for (const u of await db.user.findMany({ where: { username: { startsWith: "student:" } } })) await db.student.updateMany({ where: { userId: u.id }, data: { userId: null } });
  await app.close();
  await db.$disconnect();
});

describe("activation", () => {
  it("needs the exact Student ID and the registered name (case, spaces and Bangla tolerated), nothing else", async () => {
    const s = await make({ fullNameBn: "নুসরাত জাহান মিম" });
    await activate({ fullName: "Nusrat Jahan", studentId: s.studentNo }).expect(401);
    await activate({ fullName: s.fullName, studentId: `${s.studentNo}9` }).expect(401);
    await activate({ fullName: s.fullName, studentId: s.studentNo, school: "ctg-model" }).expect(401);
    await activate({ fullName: s.fullName, studentId: s.studentNo, password: "short" }).expect(400);
    expect(await db.auditLog.count({ where: { action: "portal.activation_failed", targetId: s.id } })).toBe(1);
    const r = (await activate({ fullName: "  nusrat   JAHAN mim ", studentId: ` ${s.studentNo.toLowerCase()} ` }).expect(200)).body;
    expect(r.activeTenantId).toBe(fx.a.id);
    const row = await db.student.findUniqueOrThrow({ where: { id: s.id } });
    const user = await db.user.findUniqueOrThrow({ where: { id: row.userId! }, include: { memberships: { include: { roles: { include: { role: true } } } } } });
    expect(user).toMatchObject({ email: null, phone: null, username: `student:${s.id}` });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.memberships.map((m) => [m.tenantId, m.status, m.roles.map((x) => x.role.key)])).toEqual([[fx.a.id, "ACTIVE", ["STUDENT"]]]);
    expect((await portal(r.accessToken).expect(200)).body.children.map((c: { id: string }) => c.id)).toEqual([s.id]);
    await api(app).get(`${T}/students`).set(bearer(r.accessToken)).expect(403);
    expect(await db.auditLog.count({ where: { action: "portal.student_activated", targetId: s.id, actorUserId: user.id } })).toBe(1);
    // Already active: told only to someone who knows the name; the password is untouched.
    await activate({ fullName: s.fullName, studentId: s.studentNo, password: "take-over-attempt" }).expect(409);
    await activate({ fullName: "Someone Else", studentId: s.studentNo }).expect(401);
    await signIn(s.studentNo, "take-over-attempt").expect(401);

    const bn = await make({ fullNameBn: "নুসরাত জাহান মিম" });
    await activate({ fullName: "নুসরাত জাহান  মিম", studentId: bn.studentNo }).expect(200);
  });

  it("one login under concurrency; a withdrawn student can't; open invitations die", async () => {
    const s = await make();
    const inv = (await api(app).post(`${T}/students/${s.id}/invitations`).set(bearer(owner)).send({}).expect(201)).body;
    const rs = await Promise.all([1, 2, 3].map(() => activate({ fullName: s.fullName, studentId: s.studentNo })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(await db.user.count({ where: { username: `student:${s.id}` } })).toBe(1);
    expect((await api(app).get(`/api/v1/public/invitations/${inv.code}`).expect(200)).body.status).toBe("REVOKED");
    const w = await make({ status: "WITHDRAWN" });
    await activate({ fullName: w.fullName, studentId: w.studentNo }).expect(409);
  });

  it("name guessing is capped per student — then even the right name is refused", async () => {
    const s = await make();
    for (let i = 0; i < 5; i++) await activate({ fullName: `Guess ${i}`, studentId: s.studentNo }).expect(401);
    await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(401);
    expect((await db.student.findUniqueOrThrow({ where: { id: s.id } })).userId).toBeNull();
  });

  it("an invitation accepts only its own student, and only by name + Student ID", async () => {
    const s = await make();
    const twin = await make(); // same name, different ID
    const inv = (await api(app).post(`${T}/students/${s.id}/invitations`).set(bearer(owner)).send({}).expect(201)).body;
    const accept = (body: object) => api(app).post(`/api/v1/public/invitations/${inv.code}/accept`).send({ password: PW, ...body });
    await accept({ mode: "register", fullName: s.fullName, identifier: "01799111222" }).expect(400);
    await accept({ mode: "signin", identifier: "rahima.akter@example.test" }).expect(400);
    await accept({ mode: "student", fullName: twin.fullName, studentId: twin.studentNo }).expect(401);
    await accept({ mode: "student", fullName: "Other Name", studentId: s.studentNo }).expect(401);
    expect((await db.portalInvitation.findUniqueOrThrow({ where: { id: inv.id } })).usedAt).toBeNull();
    await accept({ mode: "student", fullName: s.fullName, studentId: s.studentNo }).expect(200);
    expect((await db.portalInvitation.findUniqueOrThrow({ where: { id: inv.id } })).usedAt).not.toBeNull();
    // Guardians keep e-mail / mobile; the student form is refused for them.
    const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.b.id, userId: null, students: { some: {} } } });
    const gi = (await api(app).post(`${T}/guardians/${g.id}/invitations`).set(bearer(ctgOwner)).send({}).expect(201)).body;
    await api(app).post(`/api/v1/public/invitations/${gi.code}/accept`).send({ mode: "student", fullName: g.fullName, studentId: s.studentNo, password: PW }).expect(400);
  });
});

describe("sign in with Student ID", () => {
  it("resolves by school when the same ID exists at two schools", async () => {
    const no = `ZZDUP-${Date.now()}`;
    const a = await make({ studentNo: no });
    const b = await make({ studentNo: no, tenant: "b" });
    expect((await activate({ fullName: a.fullName, studentId: no }).expect(400)).body.error.code).toBe("SCHOOL_REQUIRED");
    await activate({ fullName: a.fullName, studentId: no, school: "dhaka-ideal" }).expect(200);
    // Only one activated login so far → unique, no code needed.
    expect((await signIn(no.toLowerCase()).expect(200)).body.activeTenantId).toBe(fx.a.id);
    await activate({ fullName: b.fullName, studentId: no, school: "ctg-model", password: "ctg-student-pass" }).expect(200);
    expect((await signIn(no).expect(400)).body.error.code).toBe("SCHOOL_REQUIRED");
    expect((await signIn(no, "ctg-student-pass", " CTG-Model ").expect(200)).body.activeTenantId).toBe(fx.b.id);
    await signIn(no, PW, "ctg-model").expect(401); // the other school's password
    await signIn(no, PW, "no-such-school").expect(401);
  });

  it("locks after five failures; unknown and unactivated look like a wrong password; e-mail logins still work", async () => {
    const s = await make();
    const unactivated = (await signIn(s.studentNo).expect(401)).body.error;
    const unknown = (await signIn("NOBODY-1").expect(401)).body.error;
    expect([unactivated.code, unactivated.message]).toEqual([unknown.code, unknown.message]);
    await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(200);
    for (let i = 0; i < 5; i++) await signIn(s.studentNo, "wrong-password").expect(401);
    await signIn(s.studentNo).expect(401);
    await api(app).post("/api/v1/auth/login").send({ identifier: s.studentNo, password: PW }).expect(400);
    await login(app, "01711000101");
    await login(app, "principal@dhaka-ideal.test");
  });

  it("a suspended membership can't sign in", async () => {
    const s = await make();
    const r = (await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(200)).body;
    await db.membership.update({ where: { tenantId_userId: { tenantId: fx.a.id, userId: r.user.id } }, data: { status: "SUSPENDED" } });
    await signIn(s.studentNo).expect(403);
  });
});

describe("passwords", () => {
  it("a student changes their own: current one checked, other sessions end, audited in the school's log", async () => {
    const s = await make();
    await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(200);
    const [here, there] = [(await signIn(s.studentNo).expect(200)).body, (await signIn(s.studentNo).expect(200)).body];
    const change = (body: object) => api(app).post("/api/v1/auth/change-password").set(bearer(here.accessToken)).send(body);
    await change({ currentPassword: "not-the-password", newPassword: "brand-new-pass-1" }).expect(400);
    await change({ currentPassword: PW, newPassword: "short" }).expect(400);
    await change({ currentPassword: PW, newPassword: PW }).expect(400);
    await change({ currentPassword: PW, newPassword: "brand-new-pass-1" }).expect(204);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: there.refreshToken }).expect(401);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: here.refreshToken }).expect(200);
    await signIn(s.studentNo).expect(401);
    await signIn(s.studentNo, "brand-new-pass-1").expect(200);
    expect(await db.auditLog.count({ where: { tenantId: fx.a.id, action: "auth.password_changed", actorUserId: here.user.id } })).toBe(1);
    expect((await db.user.findUniqueOrThrow({ where: { id: here.user.id } })).passwordHash).toMatch(/^\$argon2id\$/);
  });

  it("an admin resets a forgotten one: sessions end, change is forced, audited without the password", async () => {
    const s = await make();
    expect((await account(admin, s.id).expect(200)).body).toMatchObject({ studentId: s.studentNo, school: "dhaka-ideal", status: "NOT_ACTIVATED", canReset: false });
    await reset(admin, s.id, { password: "temporary-pass-1" }).expect(409);
    const old = (await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(200)).body;
    for (let i = 0; i < 5; i++) await signIn(s.studentNo, "forgotten-password").expect(401);
    expect((await account(admin, s.id).expect(200)).body).toMatchObject({ status: "ACTIVE", canReset: true, mustChangePassword: false });
    await reset(admin, s.id, { password: "short" }).expect(400);
    await reset(admin, s.id, { password: "temporary-pass-1" }).expect(200);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: old.refreshToken }).expect(401);
    const now = (await signIn(s.studentNo, "temporary-pass-1").expect(200)).body; // also lifts the lockout
    expect((await portal(now.accessToken).expect(403)).body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    await api(app).post("/api/v1/auth/change-password").set(bearer(now.accessToken)).send({ currentPassword: "temporary-pass-1", newPassword: "my-own-password-1" }).expect(204);
    await portal(now.accessToken).expect(200);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "student.password_reset", targetId: s.id } });
    expect(log).toMatchObject({ tenantId: fx.a.id, actorType: "USER", metadata: { mustChangePassword: true } });
    expect(JSON.stringify(log)).not.toContain("temporary-pass-1");
    await reset(owner, s.id, { password: "no-forced-change-1", mustChangePasswordOnNextLogin: false }).expect(200);
    await portal((await signIn(s.studentNo, "no-forced-change-1").expect(200)).body.accessToken).expect(200);
  });

  it("only authorised admins in scope; never someone who outranks them or a login shared elsewhere", async () => {
    const s = await make();
    const r = (await activate({ fullName: s.fullName, studentId: s.studentNo }).expect(200)).body;
    const body = { password: "temporary-pass-1" };
    await ensureTeacher(db, PURE_TEACHER);
    await reset((await login(app, PURE_TEACHER.email)).accessToken, s.id, body).expect(403);
    await reset(accountant, s.id, body).expect(403);
    await reset(ctgOwner, s.id, body).expect(404);
    await account(ctgOwner, s.id).expect(404);
    await reset(r.accessToken, s.id, body).expect(403);
    await account(r.accessToken, s.id).expect(403);

    const m = await db.membership.findUniqueOrThrow({ where: { tenantId_userId: { tenantId: fx.a.id, userId: r.user.id } } });
    const top = await db.role.findFirstOrThrow({ where: { tenantId: fx.a.id, key: "TENANT_OWNER" } });
    const grant = await db.membershipRole.create({ data: { tenantId: fx.a.id, membershipId: m.id, roleId: top.id, scopeType: "TENANT" } });
    await reset(admin, s.id, body).expect(403);
    await db.membershipRole.delete({ where: { id: grant.id } });
    await db.membership.create({ data: { tenantId: fx.b.id, userId: r.user.id, status: "ACTIVE" } });
    await reset(owner, s.id, body).expect(403);
    expect((await account(owner, s.id).expect(200)).body).toMatchObject({ canReset: false, blockedReason: expect.stringContaining("outside your school") });
    await signIn(s.studentNo).expect(200); // unchanged throughout
  });

  it("a campus admin resets only their own campus — permissions held elsewhere don't add up", async () => {
    const u = await db.user.create({ data: { email: `p11.${Date.now()}@example.test`, fullName: "Mixed Admin", passwordHash: (await db.user.findUniqueOrThrow({ where: { email: "admin@dhaka-ideal.test" } })).passwordHash } });
    const m = await db.membership.create({ data: { tenantId: fx.a.id, userId: u.id, status: "ACTIVE", activatedAt: new Date() } });
    const grant = async (key: string, scope: object) => db.membershipRole.create({ data: { tenantId: fx.a.id, membershipId: m.id, roleId: (await db.role.findFirstOrThrow({ where: { tenantId: fx.a.id, key } })).id, ...scope } as never });
    await grant("CAMPUS_ADMIN", { scopeType: "CAMPUS", campusId: fx.mirpur.id, institutionId: fx.dic.id });
    await grant("ADMISSION_OFFICER", { scopeType: "INSTITUTION", institutionId: fx.dic.id });
    const token = (await login(app, u.email!)).accessToken;
    const on = (campusId: string) => db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: null, status: "ACTIVE", enrollments: { some: { status: "ACTIVE", section: { campusId } } } }, orderBy: { studentNo: "desc" } });
    for (const [campus, status] of [[fx.mirpur.id, 200], [fx.motijheel.id, 403]] as const) {
      const s = await on(campus);
      await activate({ fullName: s.fullName, studentId: s.studentNo, school: "dhaka-ideal" }).expect(200);
      await reset(token, s.id, { password: "temporary-pass-1" }).expect(status);
    }
  });
});
