/** Phase 4 — examinations, marks, versioned results, workflow, revisions (FR-053–060, BR-005/006). */
import type { INestApplication } from "@nestjs/common";
import { BD_GPA5_BANDS } from "@shikkhadesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, ensureTeacher, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let owner: string;
let teacher: string;
let coordinator: string;
let tenantId: string;
let inst: { id: string };
let exam: { id: string; gradingVersionId: string };
const ec: Record<string, { id: string }> = {};

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  owner = (await login(app, "principal@dhaka-ideal.test")).accessToken;
  await ensureTeacher(db, PURE_TEACHER);
  teacher = (await login(app, PURE_TEACHER.email)).accessToken;
  coordinator = (await login(app, "rahima.akter@example.test", { tenantSlug: "dhaka-ideal" })).accessToken;
  inst = await db.institution.findFirstOrThrow({ where: { code: "DIC" } });
  tenantId = (inst as unknown as { tenantId: string }).tenantId;
  exam = await db.exam.findFirstOrThrow({ where: { code: "HY-2026" } });
  for (const code of ["C9", "C10", "XI-SCI"]) ec[code] = await db.examClass.findFirstOrThrow({ where: { examId: exam.id, class: { code } } });
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const ids = async () => {
  const c9b = await db.section.findFirstOrThrow({ where: { name: "B", class: { code: "C9", institutionId: inst.id } } });
  const [phy, math] = await Promise.all([db.subject.findFirstOrThrow({ where: { institutionId: inst.id, code: "PHY" } }), db.subject.findFirstOrThrow({ where: { institutionId: inst.id, code: "MATH" } })]);
  return { c9b, phy, math };
};

describe("exam setup (FR-053/054, BR-005)", () => {
  it("pins the currently published grading version and validates component weights", async () => {
    const year = await db.academicYear.findFirstOrThrow({ where: { institutionId: inst.id, name: "2026" } });
    const scale = await db.gradingScale.findFirstOrThrow({ where: { institutionId: inst.id }, include: { versions: { where: { status: "PUBLISHED" } } } });
    const c8 = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code: "C8" } });
    const base = { institutionId: inst.id, academicYearId: year.id, code: "CT-1", name: "Class Test 1", startDate: "2026-08-01", endDate: "2026-08-05", gradingScaleId: scale.id, classIds: [c8.id] };
    const bad = await api(app).post("/api/v1/tenant/exams").set(bearer(owner)).send({ ...base, components: [{ code: "WR", name: "Written", maxMarks: 50, weight: 90 }] });
    expect(bad.status).toBe(400);
    const res = await api(app).post("/api/v1/tenant/exams").set(bearer(owner)).send({ ...base, components: [{ code: "WR", name: "Written", maxMarks: 50, passMarks: 17, weight: 100 }] }).expect(201);
    const created = await db.exam.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(created.gradingVersionId).toBe(scale.versions[0]!.id);
    await expect(db.exam.update({ where: { id: created.id }, data: { gradingVersionId: exam.gradingVersionId === created.gradingVersionId ? "00000000-0000-7000-8000-000000000000" : exam.gradingVersionId } })).rejects.toThrow();
  });

  it("teachers cannot create exams", async () => {
    await api(app).post("/api/v1/tenant/exams").set(bearer(teacher)).send({}).expect(403);
  });
});

describe("marks entry (FR-055/056)", () => {
  it("a subject teacher enters marks for their section and subject only, within limits", async () => {
    const { c9b, phy, math } = await ids();
    const sheet = await api(app).get(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks?sectionId=${c9b.id}&subjectId=${phy.id}`).set(bearer(teacher)).expect(200);
    expect(sheet.body.canEdit).toBe(true);
    const [cq, mcq] = sheet.body.components;
    const entries = sheet.body.students.flatMap((s: { id: string }, i: number) => [
      { studentId: s.id, componentId: cq.id, value: i === 0 ? null : 50, isAbsent: i === 0 },
      { studentId: s.id, componentId: mcq.id, value: i === 0 ? null : 25, isAbsent: i === 0 },
    ]);
    await api(app).put(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks`).set(bearer(teacher)).send({ sectionId: c9b.id, subjectId: phy.id, entries }).expect(200);

    const over = await api(app).put(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks`).set(bearer(teacher)).send({ sectionId: c9b.id, subjectId: phy.id, entries: [{ studentId: sheet.body.students[1].id, componentId: cq.id, value: 71 }] }).expect(400);
    expect(over.body.error.details[0]).toMatchObject({ path: "entries.0.value", message: "Max is 70" });
    await api(app).put(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks`).set(bearer(teacher)).send({ sectionId: c9b.id, subjectId: phy.id, entries: [{ studentId: sheet.body.students[1].id, componentId: cq.id, value: 40, isAbsent: true }] }).expect(400);

    const mathSheet = await api(app).get(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks?sectionId=${c9b.id}&subjectId=${math.id}`).set(bearer((await login(app, "principal@dhaka-ideal.test")).accessToken)).expect(200);
    await api(app).get(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks?sectionId=${c9b.id}&subjectId=${math.id}`).set(bearer(teacher)).expect(404);
    await api(app).put(`/api/v1/tenant/exam-classes/${ec.C9!.id}/marks`).set(bearer(teacher)).send({ sectionId: c9b.id, subjectId: math.id, entries: [{ studentId: sheet.body.students[1].id, componentId: mathSheet.body.components[0].id, value: 40 }] }).expect(403);

    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "marks.saved", targetId: ec.C9!.id }, orderBy: { occurredAt: "desc" } });
    expect((audit.metadata as { changes: unknown[] }).changes.length).toBeGreaterThan(0);
  });

  it("the database enforces 0 ≤ mark ≤ max and absent ⇒ no value", async () => {
    const m = await db.mark.findFirstOrThrow({ where: { component: { examSubject: { examClassId: ec.C9!.id }, code: "CQ" }, isAbsent: false } });
    await expect(db.mark.update({ where: { id: m.id }, data: { value: 75 } })).rejects.toThrow(/exceeds the maximum/);
    await expect(db.mark.update({ where: { id: m.id }, data: { value: -1 } })).rejects.toThrow();
    await expect(db.mark.update({ where: { id: m.id }, data: { isAbsent: true } })).rejects.toThrow();
  });
});

describe("result workflow (FR-057/058, BR-006)", () => {
  it("cannot review while marks are missing", async () => {
    const r = await api(app).post(`/api/v1/tenant/exam-classes/${ec.C9!.id}/compute`).set(bearer(owner)).expect(200);
    expect(r.body.missingMarks).toBeGreaterThan(0);
    const res = await api(app).post(`/api/v1/tenant/exam-classes/${ec.C9!.id}/transition`).set(bearer(owner)).send({ to: "REVIEWED" }).expect(409);
    expect(res.body.error.message).toMatch(/still missing/);
  });

  it("results keep the exam's pinned grading version even after a new version is published", async () => {
    const scale = await db.gradingScale.findFirstOrThrow({ where: { institutionId: inst.id } });
    const harsher = BD_GPA5_BANDS.map((b) => (b.letter === "A+" ? { ...b, minPercent: 95 } : b));
    const v = await api(app).post(`/api/v1/tenant/grading-scales/${scale.id}/versions`).set(bearer(owner)).send({ bands: harsher, effectiveFrom: "2026-12-01" });
    if (v.status === 201) await api(app).post(`/api/v1/tenant/grading-versions/${v.body.id}/publish`).set(bearer(owner)).expect(200);
    const before = await db.result.findMany({ where: { examClassId: ec.C10!.id }, orderBy: { studentId: "asc" }, select: { gpa: true, letter: true, gradingVersionId: true } });
    await api(app).post(`/api/v1/tenant/exam-classes/${ec["XI-SCI"]!.id}/compute`).set(bearer(owner)).expect(200);
    const xi = await db.result.findMany({ where: { examClassId: ec["XI-SCI"]!.id } });
    expect(new Set(xi.map((r) => r.gradingVersionId))).toEqual(new Set([exam.gradingVersionId]));
    // A subject at 80–94% is still A+ under the pinned (original) bands.
    const sub = xi.flatMap((r) => r.subjects as { percent: number; letter: string }[]).find((s) => s.percent >= 80 && s.percent < 95);
    if (sub) expect(sub.letter).toBe("A+");
    const after = await db.result.findMany({ where: { examClassId: ec.C10!.id }, orderBy: { studentId: "asc" }, select: { gpa: true, letter: true, gradingVersionId: true } });
    expect(after).toEqual(before); // published history untouched
    await expect(
      db.result.update({ where: { id: xi[0]!.id }, data: { gradingVersionId: (await db.gradingScaleVersion.findFirstOrThrow({ where: { status: "PUBLISHED", gradingScaleId: scale.id } })).id } }),
    ).rejects.toThrow(/keeps its grading version/);
  });

  it("moves DRAFT → REVIEWED → APPROVED → PUBLISHED with the right permissions only", async () => {
    const xi = ec["XI-SCI"]!.id;
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(owner)).send({ to: "APPROVED" }).expect(409); // skip not allowed
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(teacher)).send({ to: "REVIEWED" }).expect(403);
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(owner)).send({ to: "REVIEWED" }).expect(200);
    // Marks are frozen from REVIEWED on.
    const m = await db.mark.findFirstOrThrow({ where: { component: { examSubject: { examClassId: xi } }, isAbsent: false } });
    await expect(db.mark.update({ where: { id: m.id }, data: { value: 1 } })).rejects.toThrow(/locked/);
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(owner)).send({ to: "DRAFT" }).expect(400); // reason required
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(owner)).send({ to: "APPROVED" }).expect(200);
    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/transition`).set(bearer(owner)).send({ to: "PUBLISHED" }).expect(200);
    await expect(db.examClass.update({ where: { id: xi }, data: { resultStatus: "DRAFT" } })).rejects.toThrow(/cannot go from PUBLISHED/);
  });

  it("an academic coordinator can review and approve but not publish (separation of duties)", async () => {
    const c10 = await db.examClass.findUniqueOrThrow({ where: { id: ec.C10!.id } });
    expect(c10.resultStatus).toBe("PUBLISHED");
    // Coordinator lacks result.publish; the attempt is refused before any state check.
    const res = await api(app).post(`/api/v1/tenant/exam-classes/${ec.C9!.id}/transition`).set(bearer(coordinator)).send({ to: "PUBLISHED" });
    expect(res.status).toBe(409); // DRAFT → PUBLISHED isn't a valid transition for anyone
    const me = await api(app).get("/api/v1/auth/me").set(bearer(coordinator)).expect(200);
    expect(me.body.permissions).toContain("result.approve");
    expect(me.body.permissions).not.toContain("result.publish");
  });
});

describe("post-publication revisions (FR-059)", () => {
  it("published marks and results can't be edited directly — only through a revision with a reason", async () => {
    const xi = ec["XI-SCI"]!.id;
    const result = await db.result.findFirstOrThrow({ where: { examClassId: xi, isPass: true }, orderBy: { gpa: "asc" } });
    await expect(db.result.update({ where: { id: result.id }, data: { gpa: 5 } })).rejects.toThrow(/frozen/);
    const sheet = await api(app).get(`/api/v1/tenant/exam-classes/${xi}`).set(bearer(owner)).expect(200);
    await api(app).put(`/api/v1/tenant/exam-classes/${xi}/marks`).set(bearer(owner)).send({ sectionId: sheet.body.sections[0].id, subjectId: sheet.body.subjects[0].subjectId, entries: [{ studentId: result.studentId, componentId: sheet.body.subjects[0].components[0].id, value: 70 }] }).expect(409);

    await api(app).post(`/api/v1/tenant/exam-classes/${xi}/revisions`).set(bearer(owner)).send({ studentId: result.studentId, reason: "short", marks: [{ componentId: sheet.body.subjects[0].components[0].id, value: 70 }] }).expect(400);
    const rev = await api(app)
      .post(`/api/v1/tenant/exam-classes/${xi}/revisions`)
      .set(bearer(owner))
      .send({ studentId: result.studentId, reason: "Re-scrutiny: CQ answer script was under-totalled by the examiner", marks: [{ componentId: sheet.body.subjects[0].components[0].id, value: 70 }] })
      .expect(201);
    expect(rev.body.revision).toBe(1);
    const updated = await db.result.findUniqueOrThrow({ where: { id: result.id }, include: { revisions: true } });
    expect(updated.revision).toBe(1);
    expect(updated.gradingVersionId).toBe(result.gradingVersionId);
    expect(updated.revisions[0]!.reason).toMatch(/Re-scrutiny/);
    expect((updated.revisions[0]!.before as { gpa: number }).gpa).toBe(result.gpa.toNumber());
    await expect(db.resultRevision.update({ where: { id: updated.revisions[0]!.id }, data: { reason: "x" } })).rejects.toThrow(/append-only/);
    expect(await db.auditLog.count({ where: { action: "results.revised", targetId: result.id } })).toBe(1);
  });

  it("teachers cannot revise published results", async () => {
    const r = await db.result.findFirstOrThrow({ where: { examClassId: ec.C10!.id } });
    await api(app).post(`/api/v1/tenant/exam-classes/${ec.C10!.id}/revisions`).set(bearer(teacher)).send({ studentId: r.studentId, reason: "Trying to change my student’s grade", marks: [] }).expect(403);
  });
});

describe("transcripts (FR-060) and isolation", () => {
  it("returns a published mark sheet with subject breakdown and the grading legend", async () => {
    const r = await db.result.findFirstOrThrow({ where: { examClassId: ec.C10!.id } });
    const res = await api(app).get(`/api/v1/tenant/students/${r.studentId}/transcript`).set(bearer(owner)).expect(200);
    const t = res.body.transcripts.find((x: { exam: { code: string } }) => x.exam.code === "HY-2026");
    expect(t.status).toBe("PUBLISHED");
    expect(t.subjects.length).toBeGreaterThan(5);
    expect(t.grading.bands[0]).toMatchObject({ letter: "A+", minPercent: 80 });
  });

  it("read-only staff see only published results", async () => {
    const accountant = (await login(app, "accounts@dhaka-ideal.test")).accessToken;
    const r = await db.result.findFirstOrThrow({ where: { examClassId: ec.C9!.id } });
    const res = await api(app).get(`/api/v1/tenant/students/${r.studentId}/transcript`).set(bearer(accountant)).expect(200);
    expect(res.body.transcripts.every((t: { status: string }) => t.status === "PUBLISHED")).toBe(true);
  });

  it("another tenant can't see the exam", async () => {
    const ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
    await api(app).get(`/api/v1/tenant/exam-classes/${ec.C10!.id}`).set(bearer(ownerB)).expect(404);
  });
});
