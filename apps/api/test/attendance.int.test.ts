/** Phase 4 — attendance (FR-047–051, BR-007). */
import type { INestApplication } from "@nestjs/common";
import { attendancePercent } from "@shikkhadesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayIso } from "../src/common/dates.js";
import { api, bearer, createApp, ensureTeacher, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let teacher: string;
let owner: string;
let mySection: { id: string; tenantId: string };
let otherSection: { id: string };
const today = todayIso();

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  const fx = await ensureTeacher(db, PURE_TEACHER);
  teacher = (await login(app, PURE_TEACHER.email)).accessToken;
  owner = (await login(app, "principal@dhaka-ideal.test")).accessToken;
  mySection = fx.section;
  const mine = (await db.teacherAssignment.findMany({ where: { teacherId: fx.teacher.id } })).map((a) => a.sectionId);
  // Same campus (so read access exists) but not assigned.
  otherSection = await db.section.findFirstOrThrow({ where: { campusId: fx.section.campusId, id: { notIn: mine }, enrollments: { some: { status: "ACTIVE" } } } });
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

function roster(token: string, sectionId: string, date = today) {
  return api(app).get(`/api/v1/tenant/attendance/sheet?sectionId=${sectionId}&date=${date}`).set(bearer(token));
}

describe("teacher scope (FR-047)", () => {
  it("lists the teacher's own sections as recordable and others as read-only", async () => {
    const res = await api(app).get("/api/v1/tenant/attendance/my-sections").set(bearer(teacher)).expect(200);
    const mine = res.body.find((s: { id: string }) => s.id === mySection.id);
    expect(mine).toMatchObject({ canRecord: true });
    expect(res.body.find((s: { id: string }) => s.id === otherSection.id)?.canRecord ?? false).toBe(false);
  });

  it("refuses attendance for a section the teacher isn't assigned to", async () => {
    const sheet = await roster(owner, otherSection.id);
    const res = await api(app)
      .put("/api/v1/tenant/attendance/sessions")
      .set(bearer(teacher))
      .send({ sectionId: otherSection.id, date: today, records: sheet.body.students.map((s: { id: string }) => ({ studentId: s.id, status: "PRESENT" })) });
    expect(res.status).toBe(403);
  });

  it("refuses future dates", async () => {
    const res = await api(app).put("/api/v1/tenant/attendance/sessions").set(bearer(teacher)).send({ sectionId: mySection.id, date: "2026-12-31", records: [{ studentId: "00000000-0000-7000-8000-000000000000", status: "PRESENT" }] });
    expect(res.status).toBe(400);
  });
});

describe("taking attendance, duplicates and corrections (FR-049/050, BR-007)", () => {
  let recordId: string;
  let students: { id: string }[];

  it("rejects an incomplete submission, then accepts a full one", async () => {
    const sheet = await roster(teacher, mySection.id).expect(200);
    expect(sheet.body.canRecord).toBe(true);
    expect(sheet.body.session).toBeNull();
    students = sheet.body.students;
    const partial = await api(app).put("/api/v1/tenant/attendance/sessions").set(bearer(teacher)).send({ sectionId: mySection.id, date: today, submit: true, records: [{ studentId: students[0]!.id, status: "PRESENT" }] });
    if (students.length > 1) expect(partial.status).toBe(400);
    const records = students.map((s, i) => ({ studentId: s.id, status: i === 0 ? "ABSENT" : "PRESENT" }));
    const res = await api(app).put("/api/v1/tenant/attendance/sessions").set(bearer(teacher)).send({ sectionId: mySection.id, date: today, submit: true, records }).expect(200);
    expect(res.body.status).toBe("SUBMITTED");
    const after = await roster(teacher, mySection.id).expect(200);
    recordId = after.body.students[0].record.id;
    expect(after.body.students[0].record.status).toBe("ABSENT");
  });

  it("does not accept a second submission for the same class and date", async () => {
    const res = await api(app).put("/api/v1/tenant/attendance/sessions").set(bearer(teacher)).send({ sectionId: mySection.id, date: today, submit: true, records: students.map((s) => ({ studentId: s.id, status: "PRESENT" })) });
    expect(res.status).toBe(409);
  });

  it("the database rejects duplicate (session, student) records", async () => {
    const r = await db.attendanceRecord.findUniqueOrThrow({ where: { id: recordId } });
    await expect(db.attendanceRecord.create({ data: { tenantId: r.tenantId, sessionId: r.sessionId, studentId: r.studentId, enrollmentId: r.enrollmentId, status: "PRESENT" } })).rejects.toThrow();
  });

  it("requires a reason to correct, records history and an audit event", async () => {
    await api(app).post(`/api/v1/tenant/attendance/records/${recordId}/corrections`).set(bearer(teacher)).send({ status: "EXCUSED", reason: "" }).expect(400);
    const res = await api(app).post(`/api/v1/tenant/attendance/records/${recordId}/corrections`).set(bearer(teacher)).send({ status: "EXCUSED", reason: "Medical certificate submitted" }).expect(201);
    expect(res.body.status).toBe("EXCUSED");
    const r = await db.attendanceRecord.findUniqueOrThrow({ where: { id: recordId }, include: { corrections: true } });
    expect(r.status).toBe("EXCUSED");
    expect(r.corrections).toHaveLength(1);
    expect(r.corrections[0]).toMatchObject({ fromStatus: "ABSENT", toStatus: "EXCUSED", reason: "Medical certificate submitted" });
    expect(await db.auditLog.count({ where: { action: "attendance.corrected", targetId: recordId } })).toBe(1);
  });

  it("the database refuses silent edits to submitted attendance and edits to history", async () => {
    await expect(db.attendanceRecord.update({ where: { id: recordId }, data: { status: "PRESENT" } })).rejects.toThrow(/require a correction/);
    const c = await db.attendanceCorrection.findFirstOrThrow({ where: { recordId } });
    await expect(db.attendanceCorrection.update({ where: { id: c.id }, data: { reason: "rewritten" } })).rejects.toThrow(/append-only/);
    const session = (await db.attendanceRecord.findUniqueOrThrow({ where: { id: recordId } })).sessionId;
    await expect(db.attendanceSession.update({ where: { id: session }, data: { status: "DRAFT" } })).rejects.toThrow(/cannot be reopened/);
  });
});

describe("summaries (FR-051)", () => {
  it("per-student and per-day percentages match the underlying records", async () => {
    const res = await api(app).get(`/api/v1/tenant/attendance/summary?sectionId=${mySection.id}&from=2026-11-01&to=2026-11-29`).set(bearer(teacher)).expect(200);
    expect(res.body.sessions).toBeGreaterThan(15);
    const s = res.body.students[0];
    const counts = await db.attendanceRecord.groupBy({ by: ["status"], where: { studentId: s.id, session: { sectionId: mySection.id, status: "SUBMITTED", subjectId: null, date: { gte: new Date("2026-11-01"), lte: new Date("2026-11-29") } } }, _count: { _all: true } });
    const c = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const g of counts) c[g.status.toLowerCase() as keyof typeof c] = g._count._all;
    expect(s).toMatchObject(c);
    expect(s.percent).toBe(attendancePercent(c));
    expect(res.body.days[0]).toHaveProperty("percent");
  });
});

describe("isolation", () => {
  it("another tenant cannot read this section's attendance", async () => {
    const ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
    await roster(ownerB, mySection.id).expect(404);
  });
});
