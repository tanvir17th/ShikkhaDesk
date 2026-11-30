/** Phase 3 — institution configuration, academic structure, grading, staff (FR-017–024, 038–040). */
import type { INestApplication } from "@nestjs/common";
import { BD_GPA5_BANDS } from "@shikkhadesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, login, ownerDb } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let ownerA: string;
let ownerB: string;
let instA: { id: string; tenantId: string };

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  ownerA = (await login(app, "principal@dhaka-ideal.test")).accessToken;
  ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
  instA = await db.institution.findFirstOrThrow({ where: { code: "DIC" } });
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("institution profile & campuses (FR-017/018)", () => {
  it("updates the profile and validates fields", async () => {
    await api(app).patch(`/api/v1/tenant/institutions/${instA.id}`).set(bearer(ownerA)).send({ phone: "+880 1711-222333", website: "https://dhaka-ideal.test" }).expect(200);
    expect((await db.institution.findUniqueOrThrow({ where: { id: instA.id } })).phone).toBe("01711222333");
    const bad = await api(app).patch(`/api/v1/tenant/institutions/${instA.id}`).set(bearer(ownerA)).send({ eiin: "abc" }).expect(400);
    expect(bad.body.error.details[0].path).toBe("eiin");
  });

  it("enforces the plan's campus limit (FR-014)", async () => {
    const instB = await db.institution.findFirstOrThrow({ where: { code: "CMS" } });
    const res = await api(app).post("/api/v1/tenant/campuses").set(bearer(ownerB)).send({ institutionId: instB.id, code: "HAL", name: "Halishahar Campus" }).expect(409);
    expect(res.body.error.message).toMatch(/plan allows 1 campus/);
  });

  it("every staff role can read basic institution info (system roles synced on boot)", async () => {
    const teacher = await login(app, "rahima.akter@example.test", { tenantSlug: "ctg-model" });
    const res = await api(app).get("/api/v1/tenant/institutions").set(bearer(teacher.accessToken)).expect(200);
    expect(res.body.map((i: { code: string }) => i.code)).toEqual(["CMS"]);
    const years = await api(app).get("/api/v1/tenant/academic-years").set(bearer(teacher.accessToken)).expect(200);
    expect(years.body.length).toBeGreaterThan(0);
  });

  it("cannot read another tenant's institution", async () => {
    await api(app).get(`/api/v1/tenant/institutions/${instA.id}`).set(bearer(ownerB)).expect(404);
  });
});

describe("academic calendar (FR-020)", () => {
  it("rejects overlapping academic years at the database level", async () => {
    const res = await api(app).post("/api/v1/tenant/academic-years").set(bearer(ownerA)).send({ institutionId: instA.id, name: "2026-B", startDate: "2026-06-01", endDate: "2027-05-31" }).expect(409);
    expect(res.body.error.message).toMatch(/overlaps another year/);
    expect(JSON.stringify(res.body)).not.toMatch(/tenant_id|daterange/); // no internals leak
  });

  it("creates a non-overlapping year with terms, rejecting terms outside or overlapping", async () => {
    const y = await api(app).post("/api/v1/tenant/academic-years").set(bearer(ownerA)).send({ institutionId: instA.id, name: "2030", startDate: "2030-01-01", endDate: "2030-12-31" }).expect(201);
    await api(app).post("/api/v1/tenant/terms").set(bearer(ownerA)).send({ academicYearId: y.body.id, name: "Half-Yearly", sequence: 1, startDate: "2030-01-01", endDate: "2030-06-30" }).expect(201);
    const overlap = await api(app).post("/api/v1/tenant/terms").set(bearer(ownerA)).send({ academicYearId: y.body.id, name: "Mid", sequence: 2, startDate: "2030-06-15", endDate: "2030-08-31" }).expect(409);
    expect(overlap.body.error.message).toMatch(/overlaps another term/);
    const outside = await api(app).post("/api/v1/tenant/terms").set(bearer(ownerA)).send({ academicYearId: y.body.id, name: "Annual", sequence: 2, startDate: "2030-07-01", endDate: "2031-01-31" }).expect(400);
    expect(outside.body.error.message).toMatch(/within the academic year/);
  });

  it("keeps a single current year", async () => {
    const y2027 = await db.academicYear.findFirstOrThrow({ where: { institutionId: instA.id, name: "2030" } });
    await api(app).post(`/api/v1/tenant/academic-years/${y2027.id}/make-current`).set(bearer(ownerA)).expect(200);
    expect(await db.academicYear.count({ where: { institutionId: instA.id, isCurrent: true } })).toBe(1);
    const y2026 = await db.academicYear.findFirstOrThrow({ where: { institutionId: instA.id, name: "2026" } });
    await api(app).post(`/api/v1/tenant/academic-years/${y2026.id}/make-current`).set(bearer(ownerA)).expect(200);
  });
});

describe("classes, sections, subjects (FR-021/024)", () => {
  it("creates an HSC stream class with a section and subject mapping", async () => {
    const campus = await db.campus.findFirstOrThrow({ where: { code: "MOT" } });
    const klass = await api(app).post("/api/v1/tenant/classes").set(bearer(ownerA)).send({ institutionId: instA.id, code: "xii-sci", name: "HSC Science (XII)", level: "HIGHER_SECONDARY", stream: "SCIENCE", sortOrder: 14 }).expect(201);
    expect(klass.body.code).toBe("XII-SCI");
    await api(app).post("/api/v1/tenant/sections").set(bearer(ownerA)).send({ classId: klass.body.id, campusId: campus.id, name: "A", capacity: 2 }).expect(201);
    const subs = await db.subject.findMany({ where: { institutionId: instA.id, code: { in: ["PHY", "CHEM", "BAN1"] } } });
    await api(app).put(`/api/v1/tenant/classes/${klass.body.id}/subjects`).set(bearer(ownerA)).send({ subjects: subs.map((s, i) => ({ subjectId: s.id, sortOrder: i })) }).expect(200);
    const list = await api(app).get(`/api/v1/tenant/classes?institutionId=${instA.id}`).set(bearer(ownerA)).expect(200);
    const created = list.body.find((c: { code: string }) => c.code === "XII-SCI");
    expect(created.subjects).toHaveLength(3);
    expect(created.sections[0].campus.code).toBe("MOT");
  });

  it("refuses a subject from another tenant in the mapping", async () => {
    const klass = await db.schoolClass.findFirstOrThrow({ where: { institutionId: instA.id, code: "C9" } });
    const foreign = await db.subject.findFirstOrThrow({ where: { institution: { code: "CMS" } } });
    await api(app).put(`/api/v1/tenant/classes/${klass.id}/subjects`).set(bearer(ownerA)).send({ subjects: [{ subjectId: foreign.id }] }).expect(400);
  });
});

describe("versioned grading (FR-022, BR-005)", () => {
  it("freezes published versions; changes go through a new version", async () => {
    const scales = await api(app).get(`/api/v1/tenant/grading-scales?institutionId=${instA.id}`).set(bearer(ownerA)).expect(200);
    const scale = scales.body[0];
    const v1 = scale.versions[0];
    expect(v1.status).toBe("PUBLISHED");
    expect(v1.bands.map((b: { letter: string; maxPercent: number }) => `${b.letter}:${b.maxPercent}`)[0]).toBe("A+:100");

    await api(app).put(`/api/v1/tenant/grading-versions/${v1.id}`).set(bearer(ownerA)).send({ bands: BD_GPA5_BANDS, effectiveFrom: "2026-01-01" }).expect(409);

    const stricter = BD_GPA5_BANDS.map((b) => (b.letter === "D" ? { ...b, minPercent: 35 } : b));
    const v2 = await api(app).post(`/api/v1/tenant/grading-scales/${scale.id}/versions`).set(bearer(ownerA)).send({ bands: stricter, effectiveFrom: "2027-01-01" }).expect(201);
    await api(app).post(`/api/v1/tenant/grading-versions/${v2.body.id}/publish`).set(bearer(ownerA)).expect(200);
    const statuses = await db.gradingScaleVersion.findMany({ where: { gradingScaleId: scale.id }, orderBy: { version: "asc" }, select: { id: true, status: true } });
    expect(statuses.filter((s) => s.status === "PUBLISHED").map((s) => s.id)).toEqual([v2.body.id]);
    expect(statuses.find((s) => s.status !== "PUBLISHED" && s.status !== "RETIRED")).toBeUndefined();
  });

  it("rejects invalid band sets (gap at 0%, grade point above the scale max)", async () => {
    const scale = await db.gradingScale.findFirstOrThrow({ where: { institutionId: instA.id } });
    await api(app).post(`/api/v1/tenant/grading-scales/${scale.id}/versions`).set(bearer(ownerA)).send({ bands: BD_GPA5_BANDS.slice(0, -1), effectiveFrom: "2028-01-01" }).expect(400);
    const tooHigh = BD_GPA5_BANDS.map((b) => (b.letter === "A+" ? { ...b, gradePoint: 6 } : b));
    await api(app).post(`/api/v1/tenant/grading-scales/${scale.id}/versions`).set(bearer(ownerA)).send({ bands: tooHigh, effectiveFrom: "2028-01-01" }).expect(400);
  });

  it("the database itself refuses edits to published bands", async () => {
    const band = await db.gradeBand.findFirstOrThrow({ where: { version: { status: "PUBLISHED" } } });
    await expect(db.gradeBand.update({ where: { id: band.id }, data: { gradePoint: 4.5 } })).rejects.toThrow(/published grading version/);
  });
});

describe("staff & teacher assignments (FR-038–040)", () => {
  let teacherId: string;
  let year: { id: string };
  let section: { id: string };
  let physics: { id: string };

  beforeAll(async () => {
    year = await db.academicYear.findFirstOrThrow({ where: { institutionId: instA.id, name: "2026" } });
    section = await db.section.findFirstOrThrow({ where: { name: "A", class: { code: "C9", institutionId: instA.id } } });
    physics = await db.subject.findFirstOrThrow({ where: { institutionId: instA.id, code: "PHY" } });
  });

  it("creates a teacher with an auto-generated, tenant-unique employee number", async () => {
    const campus = await db.campus.findFirstOrThrow({ where: { code: "MOT" } });
    const res = await api(app)
      .post("/api/v1/tenant/staff")
      .set(bearer(ownerA))
      .send({ fullName: "Taslima Begum", designation: "Assistant Teacher", campusId: campus.id, phone: "01733000111", joinDate: "2026-02-01", isTeacher: true, specialization: "Physics" })
      .expect(201);
    expect(res.body.employeeNo).toMatch(/^EMP-\d{5}$/);
    teacherId = (await db.teacherProfile.findFirstOrThrow({ where: { employeeId: res.body.id } })).id;
    const dup = await api(app).post("/api/v1/tenant/staff").set(bearer(ownerA)).send({ employeeNo: res.body.employeeNo, fullName: "X Y", designation: "Clerk", campusId: campus.id, phone: "01733000112", joinDate: "2026-02-01" });
    expect(dup.status).toBe(409);
  });

  it("rejects subjects that aren't taught in the section's class", async () => {
    const acc = await db.subject.findFirstOrThrow({ where: { institutionId: instA.id, code: "ACC" } });
    await api(app).post("/api/v1/tenant/teacher-assignments").set(bearer(ownerA)).send({ teacherId, academicYearId: year.id, sectionId: section.id, subjectId: acc.id, role: "SUBJECT_TEACHER", effectiveFrom: "2026-02-01" }).expect(400);
  });

  it("prevents two physics teachers in the same section at the same time, but allows a hand-over", async () => {
    const existing = await db.teacherAssignment.findFirst({ where: { sectionId: section.id, subjectId: physics.id, effectiveTo: null } });
    if (!existing) await api(app).post("/api/v1/tenant/teacher-assignments").set(bearer(ownerA)).send({ teacherId, academicYearId: year.id, sectionId: section.id, subjectId: physics.id, role: "SUBJECT_TEACHER", effectiveFrom: "2026-01-01" }).expect(201);
    const current = await db.teacherAssignment.findFirstOrThrow({ where: { sectionId: section.id, subjectId: physics.id, effectiveTo: null } });
    const clash = await api(app).post("/api/v1/tenant/teacher-assignments").set(bearer(ownerA)).send({ teacherId, academicYearId: year.id, sectionId: section.id, subjectId: physics.id, role: "SUBJECT_TEACHER", effectiveFrom: "2026-03-01" });
    if (current.teacherId !== teacherId) {
      expect(clash.status).toBe(409);
      expect(clash.body.error.message).toMatch(/already has a teacher for this subject/);
      await api(app).post(`/api/v1/tenant/teacher-assignments/${current.id}/end`).set(bearer(ownerA)).send({ effectiveTo: "2026-02-28" }).expect(200);
      await api(app).post("/api/v1/tenant/teacher-assignments").set(bearer(ownerA)).send({ teacherId, academicYearId: year.id, sectionId: section.id, subjectId: physics.id, role: "SUBJECT_TEACHER", effectiveFrom: "2026-03-01" }).expect(201);
    } else {
      expect(clash.status).toBe(409);
    }
  });

  it("rejects assignment dates outside the academic year", async () => {
    await api(app).post("/api/v1/tenant/teacher-assignments").set(bearer(ownerA)).send({ teacherId, academicYearId: year.id, sectionId: section.id, role: "CLASS_TEACHER", effectiveFrom: "2025-12-01" }).expect(400);
  });

  it("campus-scoped staff readers see only their campus", async () => {
    const mirpurAdmin = (await login(app, "mirpur.admin@dhaka-ideal.test")).accessToken;
    const res = await api(app).get("/api/v1/tenant/staff?pageSize=100").set(bearer(mirpurAdmin)).expect(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(new Set(res.body.items.map((e: { campus: { code: string } }) => e.campus.code))).toEqual(new Set(["MIR"]));
  });
});
