/** Phase 10 — staff lifecycle & logins (FR-003/038/039/087), assignment-bound teachers (FR-033/040/046/047/055). */
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let owner: string, admin: string, ctgOwner: string, accountant: string;
const T = "/api/v1/tenant";
let n = 0;
const phone = () => `0155${String(Date.now()).slice(-4)}${String(++n).padStart(3, "0")}`;
const staff = async (extra: Record<string, unknown> = {}) =>
  (await api(app).post(`${T}/staff`).set(bearer(owner)).send({ fullName: `Jihad Test ${++n}`, designation: "Teacher", campusId: fx.motijheel.id, phone: phone(), email: `jihad${n}.${Date.now()}@example.test`, joinDate: "2026-01-05", isTeacher: true, ...extra }).expect(201)).body as { id: string; email: string; phone: string; employeeNo: string };
const post = (token: string, path: string, body: object = {}) => api(app).post(`${T}/staff/${path}`).set(bearer(token)).send(body);
const me = (token: string) => api(app).get("/api/v1/auth/me").set(bearer(token));
const signIn = (identifier: string, password: string) => api(app).post("/api/v1/auth/login").send({ identifier, password });

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  [owner, admin, ctgOwner, accountant] = (await Promise.all(["principal@dhaka-ideal.test", "admin@dhaka-ideal.test", "headmaster@ctg-model.test", "accounts@dhaka-ideal.test"].map(async (e) => (await login(app, e)).accessToken))) as [string, string, string, string];
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("edit profile & lifecycle (FR-038, FR-087)", () => {
  it("a one-field PATCH changes only that field (defaults never leak in)", async () => {
    const e = await staff({ employmentType: "CONTRACT", specialization: "Physics", qualification: "MSc", email: `jihad@gmai.com` });
    await api(app).patch(`${T}/staff/${e.id}`).set(bearer(admin)).send({ email: "jihad@gmail.com" }).expect(200);
    const row = await db.employee.findUniqueOrThrow({ where: { id: e.id }, include: { teacher: true } });
    expect(row).toMatchObject({ email: "jihad@gmail.com", employmentType: "CONTRACT", teacher: { isActive: true, specialization: "Physics", qualification: "MSc" } });
    await api(app).patch(`${T}/staff/${e.id}`).set(bearer(admin)).send({ status: "ARCHIVED" }).expect(400); // own endpoint only
    await api(app).patch(`${T}/staff/${e.id}`).set(bearer(admin)).send({ departmentId: randomUUID() }).expect(400);
    await api(app).patch(`${T}/staff/${e.id}`).set(bearer(ctgOwner)).send({ designation: "X" }).expect(404);
    await api(app).patch(`${T}/staff/${e.id}`).set(bearer(accountant)).send({ designation: "X" }).expect(403);
  });

  it("status needs a reason, is audited to the person, ends assignments and closes the login at once", async () => {
    const e = await staff();
    await post(admin, `${e.id}/account`, { loginWith: "email", password: "first-password-1", mustChangePassword: false }).expect(201);
    const s = (await signIn(e.email, "first-password-1").expect(200)).body;
    const t = await ensureTeacher(db, PURE_TEACHER);
    const year = await db.academicYear.findFirstOrThrow({ where: { institutionId: fx.dic.id, isCurrent: true } });
    const section = await db.section.findFirstOrThrow({ where: { campusId: fx.motijheel.id, class: { institutionId: fx.dic.id, subjects: { some: {} } }, assignments: { none: {} } }, include: { class: { include: { subjects: true } } } });
    await db.teacherAssignment.create({ data: { tenantId: fx.a.id, teacherId: (await db.teacherProfile.findFirstOrThrow({ where: { employeeId: e.id } })).id, academicYearId: year.id, sectionId: section.id, subjectId: section.class.subjects[0]!.subjectId, role: "SUBJECT_TEACHER", effectiveFrom: year.startDate } });

    await post(admin, `${e.id}/status`, { status: "SUSPENDED", reason: "x" }).expect(400);
    await post(admin, `${e.id}/status`, { status: "SUSPENDED", reason: "Pending inquiry" }).expect(200);
    expect([401, 403]).toContain((await me(s.accessToken)).status);
    expect(await db.teacherAssignment.count({ where: { teacher: { employeeId: e.id }, effectiveTo: null } })).toBe(1); // suspension is temporary
    await post(admin, `${e.id}/account/toggle`, { active: true, reason: "Too early" }).expect(409);
    await post(admin, `${e.id}/status`, { status: "ACTIVE", reason: "Inquiry closed" }).expect(200);
    expect((await api(app).get(`${T}/staff/${e.id}/account`).set(bearer(admin)).expect(200)).body.status).toBe("SUSPENDED"); // never restored silently
    await post(admin, `${e.id}/account/toggle`, { active: true, reason: "Back to work" }).expect(200);
    await signIn(e.email, "first-password-1").expect(200);
    await post(admin, `${e.id}/status`, { status: "ARCHIVED", reason: "Left the school" }).expect(200);
    expect(await db.teacherAssignment.count({ where: { teacher: { employeeId: e.id }, effectiveTo: null } })).toBe(0);
    const log = await db.auditLog.findMany({ where: { targetId: e.id, action: "staff.status_changed" }, orderBy: { occurredAt: "asc" } });
    expect(log.map((l) => (l.metadata as { to: string }).to)).toEqual(["SUSPENDED", "ACTIVE", "ARCHIVED"]);
    expect(log[0]).toMatchObject({ actorType: "USER", metadata: { from: "ACTIVE", reason: "Pending inquiry", loginSuspended: true } });
  });

  it("nobody can lock out themselves or someone who outranks them", async () => {
    const principal = await db.employee.findFirstOrThrow({ where: { tenantId: fx.a.id, fullName: "Prof. Kamrul Hasan" } });
    await post(admin, `${principal.id}/status`, { status: "SUSPENDED", reason: "Hostile takeover" }).expect(403);
    await post(admin, `${principal.id}/account/reset-password`, { password: "owned-by-admin-1" }).expect(403);
    await post(admin, `${principal.id}/account/toggle`, { active: false, reason: "Hostile takeover" }).expect(403);
    await post(owner, `${principal.id}/status`, { status: "ON_LEAVE", reason: "Self service" }).expect(403);
    await signIn("principal@dhaka-ideal.test", "ShikkhaDesk@2026!").expect(200);
  });
});

describe("login provisioning (FR-003, FR-039)", () => {
  it("creates a login that works by e-mail AND employee ID, and forces the password change server-side", async () => {
    const e = await staff();
    expect((await api(app).get(`${T}/staff/${e.id}/account`).set(bearer(admin)).expect(200)).body).toMatchObject({ linked: false, suggestedRole: "TEACHER", can: { invite: true } });
    await post(admin, `${e.id}/account`, { loginWith: "email", password: "short" }).expect(400);
    await post(accountant, `${e.id}/account`, { loginWith: "email", password: "temporary-pass-1" }).expect(403);
    const r = await post(admin, `${e.id}/account`, { loginWith: "email", password: "temporary-pass-1" }).expect(201);
    expect(r.body.employeeLogin).toBe(`${e.employeeNo}@dhaka-ideal`);
    await post(admin, `${e.id}/account`, { loginWith: "phone", password: "temporary-pass-1" }).expect(409);

    const s = (await signIn(`${e.employeeNo.toLowerCase()}@dhaka-ideal`, "temporary-pass-1").expect(200)).body;
    await signIn(`${e.employeeNo}@ctg-model`, "temporary-pass-1").expect(401); // same number, other school
    const other = (await signIn(e.email, "temporary-pass-1").expect(200)).body;
    expect((await me(s.accessToken).expect(200)).body.mustChangePassword).toBe(true);
    const gate = await api(app).get(`${T}/dashboard`).set(bearer(s.accessToken)).expect(403);
    expect(gate.body.error.code).toBe("PASSWORD_CHANGE_REQUIRED");
    const change = (b: object) => api(app).post("/api/v1/auth/change-password").set(bearer(s.accessToken)).send(b);
    await change({ currentPassword: "wrong-password-9", newPassword: "my-own-password-1" }).expect(400);
    await change({ currentPassword: "temporary-pass-1", newPassword: "temporary-pass-1" }).expect(400);
    await change({ currentPassword: "temporary-pass-1", newPassword: "my-own-password-1" }).expect(204);
    await api(app).get(`${T}/dashboard`).set(bearer(s.accessToken)).expect(200);
    await me(other.accessToken).expect(401); // every other session ended
    await signIn(e.email, "temporary-pass-1").expect(401);
    expect(JSON.stringify(await db.auditLog.findMany({ where: { targetId: e.id } }))).not.toMatch(/temporary-pass|my-own/);
  });

  it("account takeover is impossible: existing logins are never adopted, shared logins never reset", async () => {
    // Staff record carrying the e-mail of someone who already has a login elsewhere.
    const trap = await staff({ email: "headmaster@ctg-model.test" });
    const before = (await db.user.findUniqueOrThrow({ where: { email: "headmaster@ctg-model.test" } })).passwordHash;
    await post(owner, `${trap.id}/account`, { loginWith: "email", password: "attacker-pass-1" }).expect(409);
    expect((await db.user.findUniqueOrThrow({ where: { email: "headmaster@ctg-model.test" } })).passwordHash).toBe(before);
    expect((await db.employee.findUniqueOrThrow({ where: { id: trap.id } })).userId).toBeNull();
    // Rahima works at both schools: neither owner may set her password.
    const rahima = await db.employee.findFirstOrThrow({ where: { tenantId: fx.a.id, fullName: "Rahima Akter" } });
    await post(owner, `${rahima.id}/account/reset-password`, { password: "attacker-pass-1" }).expect(403);
    expect((await api(app).get(`${T}/staff/${rahima.id}/account`).set(bearer(owner)).expect(200)).body).toMatchObject({ linked: true, can: { resetPassword: false, toggle: true } });
    // An admin can't mint a role above their own, nor reach another school's staff.
    const e = await staff();
    await post(admin, `${e.id}/account/invite`, { roleKey: "TENANT_OWNER" }).expect(400);
    await post(ctgOwner, `${e.id}/account`, { loginWith: "email", password: "attacker-pass-1" }).expect(404);
    await post(ctgOwner, `${e.id}/account/invite`, {}).expect(404);
  });

  it("two admins clicking at once create exactly one login", async () => {
    const e = await staff();
    const r = await Promise.all((["email", "phone"] as const).map((loginWith) => post(admin, `${e.id}/account`, { loginWith, password: "race-password-1" })));
    expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
    expect(await db.user.count({ where: { OR: [{ email: e.email }, { phone: e.phone }] } })).toBe(1);
  });

  it("invite link → accept gives exactly the chosen role at the staff member's campus; single use; dies with employment", async () => {
    const e = await staff();
    const inv = (await post(admin, `${e.id}/account/invite`, { roleKey: "TEACHER" }).expect(201)).body;
    expect((await api(app).get(`/api/v1/public/invitations/${inv.code}`).expect(200)).body).toMatchObject({ status: "VALID", kind: "EMPLOYEE" });
    const s = (await api(app).post(`/api/v1/public/invitations/${inv.code}/accept`).send({ mode: "register", fullName: "Jihad", identifier: phone(), password: "accepted-pass-1" }).expect(200)).body;
    expect((await db.employee.findUniqueOrThrow({ where: { id: e.id } })).userId).toBe(s.user.id);
    const roles = await db.membershipRole.findMany({ where: { membership: { userId: s.user.id } }, include: { role: true } });
    expect(roles).toHaveLength(1);
    expect(roles[0]).toMatchObject({ scopeType: "CAMPUS", campusId: fx.motijheel.id, role: { key: "TEACHER" } });
    await api(app).post(`/api/v1/public/invitations/${inv.code}/accept`).send({ mode: "signin", identifier: e.email, password: "x" }).expect(409);
    const e2 = await staff();
    const i2 = (await post(admin, `${e2.id}/account/invite`, {}).expect(201)).body;
    await post(admin, `${e2.id}/status`, { status: "RESIGNED", reason: "Changed their mind" }).expect(200);
    expect((await api(app).get(`/api/v1/public/invitations/${i2.code}`).expect(200)).body.status).toBe("REVOKED");
    await post(admin, `${e2.id}/account/invite`, {}).expect(409);
  });

  it("admin reset works for a school-only login and signs the person out", async () => {
    const e = await staff();
    await post(admin, `${e.id}/account`, { loginWith: "phone", password: "before-reset-1", mustChangePassword: false }).expect(201);
    const s = (await signIn(e.phone, "before-reset-1").expect(200)).body;
    await post(admin, `${e.id}/account/reset-password`, { password: "after-reset-99" }).expect(200);
    await me(s.accessToken).expect(401);
    await signIn(e.phone, "before-reset-1").expect(401);
    expect((await me((await signIn(e.phone, "after-reset-99").expect(200)).body.accessToken).expect(200)).body.mustChangePassword).toBe(true);
  });
});

describe("teacher workspace: assignments bound everything (FR-033, FR-040, FR-046, FR-047, FR-055)", () => {
  let token: string, t: Awaited<ReturnType<typeof ensureTeacher>>, outsider: { id: string; sectionId: string };
  beforeAll(async () => {
    t = await ensureTeacher(db, PURE_TEACHER);
    token = (await login(app, PURE_TEACHER.email)).accessToken;
    // SAME campus, different section: campus scope alone used to be enough.
    const en = await db.enrollment.findFirstOrThrow({ where: { status: "ACTIVE", sectionId: { not: t.section.id }, section: { campusId: t.section.campusId } } });
    outsider = { id: en.studentId, sectionId: en.sectionId };
  });
  const get = (path: string) => api(app).get(`${T}/${path}`).set(bearer(token));

  it("sees only students of the sections they teach — list, detail, attendance, transcript, photo", async () => {
    const mine = await db.enrollment.findMany({ where: { status: "ACTIVE", sectionId: t.section.id }, select: { studentId: true } });
    const list = (await get("students?pageSize=100").expect(200)).body;
    expect(list.items.map((s: { id: string }) => s.id).sort()).toEqual(mine.map((m) => m.studentId).sort());
    expect((await get(`students?pageSize=100&sectionId=${outsider.sectionId}`).expect(200)).body.items).toEqual([]);
    const detail = (await get(`students/${mine[0]!.studentId}`).expect(200)).body;
    expect(detail.canManage).toBe(false);
    expect(detail.guardians.length).toBeGreaterThan(0);
    expect(JSON.stringify(detail)).not.toMatch(/"nid"|"birthRegNo"/);
    for (const path of [`students/${outsider.id}`, `students/${outsider.id}/transcript`, `students/${outsider.id}/transcript.pdf`, `students/${outsider.id}/portal-access`, `attendance/students/${outsider.id}`]) await get(path).expect(404);
    const file = await db.fileAsset.create({ data: { tenantId: fx.a.id, purpose: "STUDENT_PHOTO", storageKey: `t/${randomUUID()}.png`, fileName: "p.png", contentType: "image/png", sizeBytes: 10, status: "AVAILABLE", uploadedById: (await db.user.findUniqueOrThrow({ where: { email: "principal@dhaka-ideal.test" } })).id } });
    const prev = (await db.student.findUniqueOrThrow({ where: { id: outsider.id } })).photoFileId;
    await db.student.update({ where: { id: outsider.id }, data: { photoFileId: file.id } });
    await get(`files/${file.id}/url`).expect(404);
    await db.student.update({ where: { id: outsider.id }, data: { photoFileId: prev } });
    for (const p of ["finance/payments", "finance/invoices", "staff", "reports/outstanding-dues", "exports", "settings"]) await get(p).expect(403);
  });

  it("attendance is limited to their sections", async () => {
    expect((await get("attendance/my-sections").expect(200)).body.map((s: { id: string }) => s.id)).toEqual([t.section.id]);
    await get(`attendance/sheet?sectionId=${outsider.sectionId}&date=2026-11-30`).expect(404);
    await get(`attendance/slots?sectionId=${outsider.sectionId}&date=2026-11-30`).expect(404);
    await get(`attendance/summary?sectionId=${outsider.sectionId}&from=2026-11-01&to=2026-11-30`).expect(404);
  });

  it("exams show only their class, section and enterable subject", async () => {
    const exams = (await get("exams").expect(200)).body as { classes: { id: string; class: { id: string } }[] }[];
    expect(new Set(exams.flatMap((e) => e.classes.map((c) => c.class.id)))).toEqual(new Set([t.section.classId]));
    const ec = exams.flatMap((e) => e.classes)[0]!;
    const view = (await get(`exam-classes/${ec.id}`).expect(200)).body;
    expect(view.sections.map((s: { id: string }) => s.id)).toEqual([t.section.id]);
    expect(view.enterable).toEqual([{ sectionId: t.section.id, subjectId: t.subject.id }]);
    const foreign = await db.examClass.findFirst({ where: { exam: { institutionId: fx.dic.id }, classId: { not: t.section.classId } } });
    if (foreign) await get(`exam-classes/${foreign.id}`).expect(404);
    // One result in their section and one in a sibling section of the SAME class.
    const row = await db.examClass.findUniqueOrThrow({ where: { id: ec.id }, include: { exam: true } });
    const pick = (sectionId: object | string) => db.enrollment.findFirstOrThrow({ where: { classId: t.section.classId, academicYearId: row.exam.academicYearId, sectionId, results: { none: { examClassId: ec.id } } } });
    const made: { id: string }[] = [];
    for (const en of [await pick(t.section.id), await pick({ not: t.section.id })]) {
      made.push(await db.result.create({ data: { tenantId: fx.a.id, examClassId: ec.id, studentId: en.studentId, enrollmentId: en.id, gradingVersionId: row.exam.gradingVersionId, totalObtained: 1, totalFull: 100, percentage: 1, gpa: 0, letter: "F", isPass: false, subjects: [] } }));
    }
    const ids = ((await get(`exam-classes/${ec.id}/results`).expect(200)).body.results as { id: string }[]).map((r) => r.id);
    expect(ids).toContain(made[0]!.id);
    expect(ids).not.toContain(made[1]!.id);
    await db.result.deleteMany({ where: { id: { in: made.map((m) => m.id) } } });
  });

  it("dashboard carries my classes; access ends the moment the assignment does", async () => {
    const d = (await get("dashboard").expect(200)).body;
    expect(d.finance).toBeNull();
    expect(d.teaching.classes.map((c: { sectionId: string }) => c.sectionId)).toEqual([t.section.id]);
    expect((await me(token).expect(200)).body.teaching).toMatchObject({ only: true, assignments: [{ sectionId: t.section.id, subjectId: t.subject.id }] });
    const a = await db.teacherAssignment.findFirstOrThrow({ where: { teacherId: t.teacher.id, effectiveTo: null } });
    await db.teacherAssignment.update({ where: { id: a.id }, data: { effectiveTo: new Date("2026-01-02") } });
    expect((await get("students").expect(200)).body.items).toEqual([]);
    await db.teacherAssignment.update({ where: { id: a.id }, data: { effectiveTo: null } });
    expect((await get("students").expect(200)).body.items.length).toBeGreaterThan(0);
  });

  it("a coordinator who also teaches keeps their wider scope", async () => {
    const s = await login(app, "rahima.akter@example.test", { tenantSlug: "dhaka-ideal" });
    const all = (await api(app).get(`${T}/students?pageSize=100`).set(bearer(s.accessToken)).expect(200)).body.total;
    expect(all).toBeGreaterThan((await get("students?pageSize=100").expect(200)).body.total);
    expect((await me(s.accessToken)).body.teaching.only).toBe(false);
  });
});
