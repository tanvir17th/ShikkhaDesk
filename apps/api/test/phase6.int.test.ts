/** Phase 6 — admissions, timetable, announcements/notifications, portals (FR-034–037, 044–046, 070–078). */
import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, appRolePool, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let accountant: string;
let teacher: string;
let ctgOwner: string;
let guardian: { token: string; userId: string; childIds: string[] };
let studentPortal: { token: string; studentId: string };
let year: { id: string };

const T = "/api/v1/tenant";

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  await ensureTeacher(db, PURE_TEACHER);
  [owner, accountant, teacher, ctgOwner] = (await Promise.all(
    ["principal@dhaka-ideal.test", "accounts@dhaka-ideal.test", PURE_TEACHER.email, "headmaster@ctg-model.test"].map(async (e) => (await login(app, e)).accessToken),
  )) as [string, string, string, string];
  const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } }, include: { students: true } });
  guardian = { token: (await login(app, g.phone)).accessToken, userId: g.userId!, childIds: g.students.map((s) => s.studentId) };
  const s = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } } });
  studentPortal = { token: (await login(app, "01711000101")).accessToken, studentId: s.id };
  year = await db.academicYear.findFirstOrThrow({ where: { institutionId: fx.dic.id, isCurrent: true } });
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const application = (classId: string, extra: Record<string, unknown> = {}) => ({
  institutionId: fx.dic.id, academicYearId: year.id, classId, fullName: "Arisha Test", dateOfBirth: "2019-05-02", gender: "FEMALE",
  guardianName: "Karim Test", guardianPhone: `0171${String(Date.now()).slice(-7)}`, guardianRelationship: "FATHER", ...extra,
});

describe("admissions pipeline (FR-034 – FR-037)", () => {
  let appId: string;
  let classId: string;

  it("staff intake creates a numbered application with a document checklist and history", async () => {
    classId = (await db.schoolClass.findFirstOrThrow({ where: { institutionId: fx.dic.id, sections: { some: { isActive: true } } }, orderBy: { sortOrder: "asc" } })).id;
    const res = await api(app).post(`${T}/admissions`).set(bearer(owner)).send(application(classId)).expect(201);
    appId = res.body.id;
    expect(res.body.number).toMatch(/^ADM-\d{4}-\d{6}$/);
    const detail = await api(app).get(`${T}/admissions/${appId}`).set(bearer(owner)).expect(200);
    expect(detail.body.status).toBe("SUBMITTED");
    expect(detail.body.documents).toHaveLength(5);
    expect(detail.body.history).toHaveLength(1);
    expect(detail.body.can.convert).toBe(false);
  });

  it("enforces the status workflow in API and database", async () => {
    await api(app).post(`${T}/admissions/${appId}/transition`).set(bearer(owner)).send({ to: "OFFERED", note: "skip ahead" }).expect(409);
    for (const to of ["SHORTLISTED", "OFFERED", "ACCEPTED"]) {
      await api(app).post(`${T}/admissions/${appId}/transition`).set(bearer(owner)).send({ to, note: `Move to ${to}` }).expect(200);
    }
    // No status change without a history row in the same transaction — even for the owner.
    await expect(db.admissionApplication.update({ where: { id: appId }, data: { status: "WITHDRAWN" } })).rejects.toThrow(/history entry/);
    const hist = await db.admissionStatusHistory.findMany({ where: { applicationId: appId } });
    expect(hist.map((h) => h.toStatus)).toEqual(["SUBMITTED", "SHORTLISTED", "OFFERED", "ACCEPTED"]);
    await expect(db.admissionStatusHistory.delete({ where: { id: hist[0]!.id } })).rejects.toThrow(/append-only/);
  });

  it("converts only after required documents are verified — exactly once, even under concurrency", async () => {
    const section = await db.section.findFirstOrThrow({ where: { classId, isActive: true } });
    const body = { sectionId: section.id, admissionDate: "2026-11-30" };
    await api(app).post(`${T}/admissions/${appId}/convert`).set(bearer(owner)).send(body).expect(409);
    const detail = await api(app).get(`${T}/admissions/${appId}`).set(bearer(owner)).expect(200);
    for (const d of detail.body.documents.filter((x: { required: boolean }) => x.required)) {
      await api(app).patch(`${T}/admissions/${appId}/documents/${d.id}`).set(bearer(owner)).send({ status: "VERIFIED", note: "Original seen" }).expect(200);
    }
    const results = await Promise.all([1, 2, 3].map(() => api(app).post(`${T}/admissions/${appId}/convert`).set(bearer(owner)).send(body)));
    expect(results.map((r) => `${r.status}:${r.body?.error?.message ?? ""}`)).toEqual(["200:", "200:", "200:"]);
    expect(new Set(results.map((r) => r.body.studentId)).size).toBe(1);
    expect(results.filter((r) => r.body.replayed === false)).toHaveLength(1);
    const student = await db.student.findUniqueOrThrow({ where: { id: results[0]!.body.studentId }, include: { enrollments: true, guardians: true } });
    expect(student.status).toBe("ACTIVE");
    expect(student.enrollments).toHaveLength(1);
    expect(student.guardians).toHaveLength(1);
    const a = await db.admissionApplication.findUniqueOrThrow({ where: { id: appId } });
    expect(a.status).toBe("ENROLLED");
    await expect(db.admissionApplication.update({ where: { id: appId }, data: { fullName: "Changed" } })).rejects.toThrow(/closed/);
  });

  it("is permission- and tenant-scoped", async () => {
    await api(app).get(`${T}/admissions`).set(bearer(teacher)).expect(403);
    await api(app).get(`${T}/admissions/${appId}`).set(bearer(ctgOwner)).expect(404);
  });

  it("accepts idempotent online applications and lets applicants check status with their phone", async () => {
    const opts = await api(app).get("/api/v1/public/admissions/dhaka-ideal").expect(200);
    expect(opts.body.institutions[0].code).toBe("DIC");
    const phone = "01755123456";
    const body = { ...application(classId, { guardianPhone: phone }), institutionId: undefined, institutionCode: "DIC", idempotencyKey: randomUUID() };
    const first = await api(app).post("/api/v1/public/admissions/dhaka-ideal").send(body).expect(201);
    const again = await api(app).post("/api/v1/public/admissions/dhaka-ideal").send(body).expect(201);
    expect(again.body.number).toBe(first.body.number);
    expect(again.body.replayed).toBe(true);
    await api(app).post("/api/v1/public/admissions/dhaka-ideal").send({ ...body, idempotencyKey: randomUUID(), website: "http://spam" }).expect(400);
    await api(app).post("/api/v1/public/admissions/no-such-school").send(body).expect(404);
    expect((await api(app).get(`/api/v1/public/admissions/dhaka-ideal/status?number=${first.body.number}&phone=01799999999`).expect(200)).body).toEqual({ found: false });
    const ok = await api(app).get(`/api/v1/public/admissions/dhaka-ideal/status?number=${first.body.number}&phone=${phone}`).expect(200);
    expect(ok.body).toMatchObject({ found: true, status: "SUBMITTED" });
    expect(JSON.stringify(ok.body)).not.toMatch(/guardianPhone|dateOfBirth/);
  });
});

describe("timetable & conflict detection (FR-044 – FR-046)", () => {
  it("rejects double-booking a teacher, a room or a section — in the API and the database", async () => {
    const taken = await db.timetableEntry.findFirstOrThrow({ where: { tenantId: fx.a.id, teacherId: { not: null }, roomId: { not: null } }, include: { section: true } });
    // Another section on the same campus.
    const other = await db.section.findFirstOrThrow({ where: { campusId: taken.section.campusId, id: { not: taken.sectionId }, class: { subjects: { some: {} } } }, include: { class: { include: { subjects: true } } } });
    const subjectId = other.class.subjects[0]!.subjectId;
    const free = await db.timetableEntry.findFirst({ where: { sectionId: other.id, dayOfWeek: taken.dayOfWeek, period: taken.period } });
    const base = { academicYearId: taken.academicYearId, sectionId: other.id, dayOfWeek: taken.dayOfWeek, period: taken.period, subjectId };
    if (free) await api(app).delete(`${T}/timetable/entries/${free.id}`).set(bearer(owner)).expect(200);

    const check = await api(app).post(`${T}/timetable/check`).set(bearer(owner)).send({ ...base, teacherId: taken.teacherId, roomId: taken.roomId }).expect(200);
    expect(check.body.conflicts.map((c: { kind: string }) => c.kind).sort()).toEqual(["ROOM_BUSY", "TEACHER_BUSY"]);
    const t = await api(app).put(`${T}/timetable/entries`).set(bearer(owner)).send({ ...base, teacherId: taken.teacherId }).expect(409);
    expect(t.body.error.details[0].path).toBe("TEACHER_BUSY");
    const r = await api(app).put(`${T}/timetable/entries`).set(bearer(owner)).send({ ...base, roomId: taken.roomId }).expect(409);
    expect(r.body.error.details[0].path).toBe("ROOM_BUSY");
    await api(app).put(`${T}/timetable/entries`).set(bearer(owner)).send(base).expect(200);
    // The unique indexes hold even if the API is bypassed.
    await expect(db.timetableEntry.create({ data: { ...base, tenantId: fx.a.id, sectionId: other.id, teacherId: taken.teacherId } })).rejects.toThrow();
    const anotherSection = await db.section.findFirstOrThrow({ where: { campusId: taken.section.campusId, id: { notIn: [taken.sectionId, other.id] } } });
    await expect(db.timetableEntry.create({ data: { ...base, tenantId: fx.a.id, sectionId: anotherSection.id, teacherId: taken.teacherId } })).rejects.toThrow(/timetable_teacher_slot|Unique/);
  });

  it("refuses break periods; teachers can read but not edit; routines are tenant-scoped", async () => {
    // A routine on the teacher's own campus (their TEACHER role is campus-scoped).
    const mine = await ensureTeacher(db, PURE_TEACHER);
    const e = await db.timetableEntry.findFirstOrThrow({ where: { tenantId: fx.a.id, section: { campusId: mine.section.campusId } }, orderBy: [{ sectionId: "asc" }, { dayOfWeek: "asc" }, { period: "asc" }] });
    await api(app).put(`${T}/timetable/entries`).set(bearer(owner)).send({ academicYearId: e.academicYearId, sectionId: e.sectionId, dayOfWeek: 0, period: 4, subjectId: e.subjectId }).expect(400);
    const routine = await api(app).get(`${T}/timetable/sections/${e.sectionId}?academicYearId=${e.academicYearId}`).set(bearer(teacher)).expect(200);
    expect(routine.body.canManage).toBe(false);
    expect(routine.body.periods.length).toBeGreaterThan(0);
    await api(app).put(`${T}/timetable/entries`).set(bearer(teacher)).send({ academicYearId: e.academicYearId, sectionId: e.sectionId, dayOfWeek: 1, period: 1, subjectId: e.subjectId }).expect(403);
    await api(app).get(`${T}/timetable/sections/${e.sectionId}?academicYearId=${e.academicYearId}`).set(bearer(ctgOwner)).expect(404);
  });
});

describe("announcements & notifications (FR-070 – FR-074)", () => {
  it("targets an audience and fans out notifications to exactly those people", async () => {
    const child = await db.enrollment.findFirstOrThrow({ where: { studentId: { in: guardian.childIds }, status: "ACTIVE" } });
    const before = (await api(app).get(`${T}/notifications`).set(bearer(guardian.token)).expect(200)).body.unread;
    const res = await api(app)
      .post(`${T}/announcements`)
      .set(bearer(owner))
      .send({ institutionId: fx.dic.id, title: "Sports day kit", body: "Bring white uniforms on Thursday.", audience: "GUARDIANS", classId: child.classId })
      .expect(201);
    expect(res.body.recipients).toBeGreaterThan(0);
    const after = await api(app).get(`${T}/notifications`).set(bearer(guardian.token)).expect(200);
    expect(after.body.unread).toBe(before + 1);
    expect(after.body.items[0]).toMatchObject({ kind: "announcement", title: "Sports day kit" });
    // Students and staff were not targeted.
    expect(await db.notification.count({ where: { announcementId: res.body.id, userId: { in: [(await db.student.findUniqueOrThrow({ where: { id: studentPortal.studentId } })).userId!] } } })).toBe(0);
    await api(app).post(`${T}/announcements`).set(bearer(teacher)).send({ institutionId: fx.dic.id, title: "x", body: "y", audience: "EVERYONE" }).expect(403);

    const g = await api(app).get(`${T}/announcements`).set(bearer(guardian.token)).expect(200);
    expect(g.body.some((a: { id: string }) => a.id === res.body.id)).toBe(true);
    expect(g.body.every((a: { audience: string }) => a.audience !== "STAFF")).toBe(true);
    const s = await api(app).get(`${T}/announcements`).set(bearer(studentPortal.token)).expect(200);
    expect(s.body.some((a: { id: string }) => a.id === res.body.id)).toBe(false);
    await api(app).get(`${T}/announcements/${res.body.id}`).set(bearer(studentPortal.token)).expect(404);

    // Opening the notice marks it read; "mark all" clears the rest.
    await api(app).get(`${T}/announcements/${res.body.id}`).set(bearer(guardian.token)).expect(200);
    expect((await api(app).get(`${T}/notifications`).set(bearer(guardian.token))).body.unread).toBe(before);
    await api(app).post(`${T}/notifications/read`).set(bearer(guardian.token)).send({ all: true }).expect(200);
    expect((await api(app).get(`${T}/notifications`).set(bearer(guardian.token))).body.unread).toBe(0);
  });

  it("a user can never read someone else's notifications, even with raw SQL in the same tenant", async () => {
    const pool = appRolePool();
    const c = await pool.connect();
    try {
      const ownerUser = (await db.user.findUniqueOrThrow({ where: { email: "principal@dhaka-ideal.test" } })).id;
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.current_tenant_id', $1, true), set_config('app.current_user_id', $2, true)", [fx.a.id, ownerUser]);
      const r = await c.query("SELECT count(*)::int AS n FROM notifications WHERE user_id = $1", [guardian.userId]);
      const u = await c.query("UPDATE notifications SET read_at = NULL WHERE user_id = $1", [guardian.userId]);
      await c.query("ROLLBACK");
      expect(r.rows[0].n).toBe(0);
      expect(u.rowCount).toBe(0);
    } finally {
      c.release();
      await pool.end();
    }
  });
});

describe("student & guardian portals (FR-075 – FR-078)", () => {
  it("a guardian sees every linked child — and only them", async () => {
    const me = await api(app).get(`${T}/portal/me`).set(bearer(guardian.token)).expect(200);
    expect(me.body.role).toBe("guardian");
    expect(me.body.children.map((c: { id: string }) => c.id).sort()).toEqual([...guardian.childIds].sort());
    for (const id of guardian.childIds) {
      for (const part of ["overview", "timetable", "attendance", "results", "fees"]) {
        await api(app).get(`${T}/portal/students/${id}/${part}`).set(bearer(guardian.token)).expect(200);
      }
    }
  });

  it("shows only PUBLISHED results and the child's own fees and receipts", async () => {
    const child = guardian.childIds[0]!;
    const res = await api(app).get(`${T}/portal/students/${child}/results`).set(bearer(guardian.token)).expect(200);
    const published = await db.result.count({ where: { studentId: child, examClass: { resultStatus: "PUBLISHED" } } });
    expect(res.body.results).toHaveLength(published);
    const fees = await api(app).get(`${T}/portal/students/${child}/fees`).set(bearer(guardian.token)).expect(200);
    const pay = fees.body.payments[0];
    if (pay) {
      const r = await api(app).get(`${T}/portal/receipts/${pay.id}`).set(bearer(guardian.token)).expect(200);
      expect(r.body.receipt.verificationCode).toMatch(/^[A-Z0-9]{12}$/);
      expect(r.body.can.reverse).toBe(false);
    }
    const tt = await api(app).get(`${T}/portal/students/${child}/timetable`).set(bearer(guardian.token)).expect(200);
    expect(tt.body.periods.length).toBeGreaterThan(0);
  });

  it("a student sees only themselves; staff can't use the portal endpoints", async () => {
    const me = await api(app).get(`${T}/portal/me`).set(bearer(studentPortal.token)).expect(200);
    expect(me.body.children.map((c: { id: string }) => c.id)).toEqual([studentPortal.studentId]);
    const other = guardian.childIds.find((id) => id !== studentPortal.studentId)!;
    await api(app).get(`${T}/portal/students/${other}/results`).set(bearer(studentPortal.token)).expect(404);
    await api(app).get(`${T}/portal/me`).set(bearer(accountant)).expect(403);
  });
});
