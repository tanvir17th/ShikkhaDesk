/** Phase 3 — student information, guardians, enrollment history, import (FR-025–033, FR-043). */
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, bearer, createApp, login, ownerDb } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let ownerA: string;
let inst: { id: string };
let y2026: { id: string };
let c9: { id: string };
let c9a: { id: string; campusId: string };

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  ownerA = (await login(app, "principal@dhaka-ideal.test")).accessToken;
  inst = await db.institution.findFirstOrThrow({ where: { code: "DIC" } });
  y2026 = await db.academicYear.findFirstOrThrow({ where: { institutionId: inst.id, name: "2026" } });
  c9 = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code: "C9" } });
  c9a = await db.section.findFirstOrThrow({ where: { classId: c9.id, name: "A" } });
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

const newStudent = (over: Record<string, unknown> = {}) => ({
  institutionId: inst.id,
  fullName: "Ayesha Siddiqua",
  fullNameBn: "আয়েশা সিদ্দিকা",
  dateOfBirth: "2011-08-20",
  gender: "FEMALE",
  admissionDate: "2026-01-10",
  birthRegNo: "20111234567890123",
  guardians: [{ relationship: "MOTHER", guardian: { fullName: "Rokeya Siddiqua", phone: "01712121212" } }],
  emergencyContacts: [{ name: "Jamal Uddin", relationship: "Uncle", phone: "01812121212" }],
  enrollment: { academicYearId: y2026.id, classId: c9.id, sectionId: c9a.id, rollNo: 77 },
  ...over,
});

describe("student creation & guardians (FR-025/029/030)", () => {
  let ayeshaId: string;

  it("creates a student with guardian, emergency contact and enrollment; number is auto-generated", async () => {
    const res = await api(app).post("/api/v1/tenant/students").set(bearer(ownerA)).send(newStudent()).expect(201);
    expect(res.body.studentNo).toMatch(/^STU-2026-\d{5}$/);
    ayeshaId = res.body.id;
    const profile = await api(app).get(`/api/v1/tenant/students/${ayeshaId}`).set(bearer(ownerA)).expect(200);
    expect(profile.body.guardians[0]).toMatchObject({ isPrimary: true, relationship: "MOTHER" });
    expect(profile.body.enrollments[0]).toMatchObject({ status: "ACTIVE", rollNo: 77 });
    expect(profile.body.statusHistory[0]).toMatchObject({ toStatus: "ACTIVE" });
    expect(profile.body.birthRegNo).toBe("20111234567890123");
  });

  it("rejects a duplicate roll in the same section and year", async () => {
    const res = await api(app).post("/api/v1/tenant/students").set(bearer(ownerA)).send(newStudent({ fullName: "Other Kid", guardians: [{ relationship: "FATHER", guardian: { fullName: "New Dad", phone: "01799887766" } }] })).expect(409);
    expect(res.body.error.message).toMatch(/roll number is already taken/);
    expect(await db.guardian.count({ where: { phone: "01799887766" } })).toBe(0); // whole transaction rolled back
  });

  it("never silently merges guardians: same phone → 409 pointing to the existing guardian", async () => {
    const res = await api(app).post("/api/v1/tenant/students").set(bearer(ownerA)).send(newStudent({ fullName: "Sibling One", enrollment: { academicYearId: y2026.id, classId: c9.id, sectionId: c9a.id, rollNo: 78 } })).expect(409);
    const existingId = res.body.error.details[0].message;
    const sib = await api(app)
      .post("/api/v1/tenant/students")
      .set(bearer(ownerA))
      .send(newStudent({ fullName: "Sibling One", birthRegNo: null, guardians: [{ guardianId: existingId, relationship: "MOTHER" }], enrollment: { academicYearId: y2026.id, classId: c9.id, sectionId: c9a.id, rollNo: 78 } }))
      .expect(201);
    const lookup = await api(app).get("/api/v1/tenant/guardians/lookup?phone=01712121212").set(bearer(ownerA)).expect(200);
    expect(lookup.body.students.map((s: { student: { id: string } }) => s.student.id).sort()).toEqual([ayeshaId, sib.body.id].sort());
    const profile = await api(app).get(`/api/v1/tenant/students/${sib.body.id}`).set(bearer(ownerA)).expect(200);
    expect(profile.body.guardians[0].guardian.students[0].student.id).toBe(ayeshaId); // sibling visible
  });

  it("hides sensitive identifiers from read-only roles (FR-026)", async () => {
    const accountant = (await login(app, "accounts@dhaka-ideal.test")).accessToken;
    const res = await api(app).get(`/api/v1/tenant/students/${ayeshaId}`).set(bearer(accountant)).expect(200);
    expect(res.body.birthRegNo).toBeUndefined();
    expect(res.body.canManage).toBe(false);
  });

  it("keeps at least one guardian", async () => {
    const g = await db.studentGuardian.findFirstOrThrow({ where: { studentId: ayeshaId } });
    await api(app).delete(`/api/v1/tenant/students/${ayeshaId}/guardians/${g.guardianId}`).set(bearer(ownerA)).expect(409);
  });
});

describe("directory search, filters and scope (FR-033)", () => {
  it("paginates server-side and searches by name, number and guardian phone", async () => {
    const page1 = await api(app).get("/api/v1/tenant/students?pageSize=10").set(bearer(ownerA)).expect(200);
    expect(page1.body.items).toHaveLength(10);
    expect(page1.body.total).toBeGreaterThan(40);
    const byName = await api(app).get("/api/v1/tenant/students?q=ayesha").set(bearer(ownerA)).expect(200);
    expect(byName.body.items[0].fullName).toBe("Ayesha Siddiqua");
    const byPhone = await api(app).get("/api/v1/tenant/students?q=0171-2121212").set(bearer(ownerA)).expect(200);
    expect(byPhone.body.total).toBe(2);
    const byClass = await api(app).get(`/api/v1/tenant/students?classId=${c9.id}&pageSize=100`).set(bearer(ownerA)).expect(200);
    expect(byClass.body.items.every((s: { enrollment: { class: { code: string } } }) => s.enrollment.class.code === "C9")).toBe(true);
  });

  it("a campus admin sees only students enrolled on their campus", async () => {
    const mirpur = (await login(app, "mirpur.admin@dhaka-ideal.test")).accessToken;
    const res = await api(app).get("/api/v1/tenant/students?pageSize=100").set(bearer(mirpur)).expect(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(new Set(res.body.items.map((s: { enrollment: { section: { campus: { code: string } } } }) => s.enrollment?.section.campus.code))).toEqual(new Set(["MIR"]));
    const motStudent = await db.enrollment.findFirstOrThrow({ where: { status: "ACTIVE", section: { campus: { code: "MOT" } } } });
    await api(app).get(`/api/v1/tenant/students/${motStudent.studentId}`).set(bearer(mirpur)).expect(404);
  });

  it("another tenant's student is not found", async () => {
    const ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
    const s = await db.student.findFirstOrThrow({ where: { institutionId: inst.id } });
    await api(app).get(`/api/v1/tenant/students/${s.id}`).set(bearer(ownerB)).expect(404);
    const res = await api(app).get("/api/v1/tenant/students?q=ayesha").set(bearer(ownerB)).expect(200);
    expect(res.body.total).toBe(0);
  });
});

describe("lifecycle & immutable enrollment history (FR-028/031, BR-004)", () => {
  it("graduating closes the open enrollment; ARCHIVED is terminal; invalid transitions are rejected", async () => {
    const s = await db.student.findFirstOrThrow({ where: { institutionId: inst.id, status: "ACTIVE", fullName: "Ayesha Siddiqua" } });
    await api(app).post(`/api/v1/tenant/students/${s.id}/status`).set(bearer(ownerA)).send({ status: "GRADUATED", reason: "Completed SSC", effectiveDate: "2026-11-30" }).expect(200);
    const enr = await db.enrollment.findFirstOrThrow({ where: { studentId: s.id } });
    expect(enr).toMatchObject({ status: "COMPLETED" });
    await api(app).post(`/api/v1/tenant/students/${s.id}/status`).set(bearer(ownerA)).send({ status: "ACTIVE", reason: "Re-admit please", effectiveDate: "2026-12-01" }).expect(409);
    await api(app).post(`/api/v1/tenant/students/${s.id}/status`).set(bearer(ownerA)).send({ status: "ARCHIVED", reason: "Records retention", effectiveDate: "2026-12-01" }).expect(200);
    const history = await db.studentStatusHistory.findMany({ where: { studentId: s.id }, orderBy: { changedAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["ACTIVE", "GRADUATED", "ARCHIVED"]);
  });

  it("the database refuses to re-point, reopen or delete enrollment history", async () => {
    const closed = await db.enrollment.findFirstOrThrow({ where: { status: "PROMOTED" } });
    await expect(db.enrollment.update({ where: { id: closed.id }, data: { rollNo: 99 } })).rejects.toThrow(/closed enrollment/);
    const open = await db.enrollment.findFirstOrThrow({ where: { status: "ACTIVE", classId: c9.id } });
    const other = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code: "C10" } });
    const otherSection = await db.section.findFirstOrThrow({ where: { classId: other.id } });
    await expect(db.enrollment.update({ where: { id: open.id }, data: { classId: other.id, sectionId: otherSection.id } })).rejects.toThrow(/immutable/);
    await expect(db.enrollment.delete({ where: { id: open.id } })).rejects.toThrow(/cannot be deleted/);
  });

  it("a section of one class cannot be used with another class (composite FK)", async () => {
    const c10 = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code: "C10" } });
    const student = await db.student.create({
      data: { tenantId: c10.tenantId, institutionId: inst.id, studentNo: "FK-TEST-1", fullName: "Fk Test", dateOfBirth: new Date("2012-01-01"), gender: "MALE", admissionDate: new Date("2026-01-01") },
    });
    await expect(
      db.enrollment.create({ data: { tenantId: c10.tenantId, studentId: student.id, academicYearId: y2026.id, classId: c10.id, sectionId: c9a.id, enrolledOn: new Date("2026-01-01") } }),
    ).rejects.toThrow(/Foreign key/i);
  });

  it("promotion creates a new enrollment and preserves every previous year", async () => {
    let y2027 = await db.academicYear.findFirst({ where: { institutionId: inst.id, name: "2027" } });
    y2027 ??= await db.academicYear.create({ data: { tenantId: c9.id && (await db.institution.findUniqueOrThrow({ where: { id: inst.id } })).tenantId, institutionId: inst.id, name: "2027", startDate: new Date("2027-01-01"), endDate: new Date("2027-12-31") } });
    const e = await db.enrollment.findFirstOrThrow({ where: { academicYearId: y2026.id, classId: c9.id, status: "ACTIVE", previousEnrollmentId: { not: null } } });
    const c10 = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code: "C10" } });
    const c10a = await db.section.findFirstOrThrow({ where: { classId: c10.id, name: "A" } });
    await api(app)
      .post("/api/v1/tenant/students/promote")
      .set(bearer(ownerA))
      .send({ fromAcademicYearId: y2026.id, toAcademicYearId: y2027.id, items: [{ studentId: e.studentId, outcome: "PROMOTED", toClassId: c10.id, toSectionId: c10a.id, rollNo: 1 }] })
      .expect(200);
    const history = await db.enrollment.findMany({ where: { studentId: e.studentId }, orderBy: { enrolledOn: "asc" }, include: { academicYear: true, class: true } });
    expect(history.map((h) => `${h.academicYear.name}:${h.class.code}:${h.status}`)).toEqual(["2025:C8:PROMOTED", "2026:C9:PROMOTED", "2027:C10:ACTIVE"]);

    const again = await api(app)
      .post("/api/v1/tenant/students/promote")
      .set(bearer(ownerA))
      .send({ fromAcademicYearId: y2026.id, toAcademicYearId: y2027.id, items: [{ studentId: e.studentId, outcome: "PROMOTED", toClassId: c10.id, toSectionId: c10a.id }] })
      .expect(400);
    expect(again.body.error.message).toMatch(/no active enrollment in 2026/);
  });
});

describe("bulk CSV import (FR-032)", () => {
  const header = "student_no,full_name,full_name_bn,date_of_birth,gender,class_code,section,roll_no,admission_date,guardian_name,guardian_relationship,guardian_phone,blood_group,present_address";

  it("serves a template with the exact columns", async () => {
    const res = await api(app).get("/api/v1/tenant/students/import/template").set(bearer(ownerA)).expect(200);
    expect(res.text.replace("﻿", "").split("\n")[0]).toBe(header);
  });

  it("reports row-level errors and refuses to commit", async () => {
    const csv = [
      header,
      ",Valid Kid,,2012-01-01,male,C8,A,61,2026-01-05,Karim Uddin,FATHER,01755000001,,",
      ",Bad Class,,2012-01-01,male,C99,A,62,2026-01-05,X Y,FATHER,01755000002,,",
      ",Bad Phone,,14/13/2012,female,C8,A,63,2026-01-05,X Y,MOTHER,12345,,",
      ",Dup Roll,,2012-01-01,male,C8,A,61,2026-01-05,Other Name,FATHER,01755000003,,",
      ",Name Clash,,2012-01-01,male,C8,A,64,2026-01-05,Different Person,FATHER,01755000001,,",
    ].join("\n");
    const res = await api(app).post("/api/v1/tenant/students/import/preview").set(bearer(ownerA)).send({ academicYearId: y2026.id, csv, fileName: "bad.csv" }).expect(200);
    expect(res.body.canCommit).toBe(false);
    expect(res.body.totalRows).toBe(5);
    const byRow = (row: number) => res.body.issues.filter((i: { row: number }) => i.row === row).map((i: { column: string }) => i.column);
    expect(byRow(3)).toContain("class_code");
    expect(byRow(4)).toEqual(expect.arrayContaining(["date_of_birth", "guardian_phone"]));
    expect(byRow(5)).toContain("roll_no");
    expect(byRow(6)).toContain("guardian_name");
    await api(app).post(`/api/v1/tenant/students/import/${res.body.jobId}/commit`).set(bearer(ownerA)).expect(409);
    expect(await db.student.count({ where: { fullName: "Valid Kid" } })).toBe(0);
  });

  it("commits a clean file atomically, linking siblings by guardian phone, exactly once", async () => {
    const existing = await db.guardian.findFirstOrThrow({ where: { tenantId: (await db.institution.findUniqueOrThrow({ where: { id: inst.id } })).tenantId, students: { some: {} } } });
    const csv = [
      header,
      `,Mim Akter,মিম আক্তার,10/02/2013,female,C7,A,71,2026-01-05,Selim Akter,FATHER,01755100100,O+,"House 5, Road 2, Mirpur"`,
      `,Mahi Akter,,2015-03-03,FEMALE,C6,A,72,2026-01-05,Selim Akter,FATHER,01755100100,,`,
      `,Sibling Of Existing,,2014-04-04,MALE,C6,B,73,2026-01-05,${existing.fullName},FATHER,${existing.phone},,`,
    ].join("\n");
    const preview = await api(app).post("/api/v1/tenant/students/import/preview").set(bearer(ownerA)).send({ academicYearId: y2026.id, csv, fileName: "intake.csv" }).expect(200);
    expect(preview.body).toMatchObject({ canCommit: true, validRows: 3, guardians: { existing: 1, new: 1 } });
    const commit = await api(app).post(`/api/v1/tenant/students/import/${preview.body.jobId}/commit`).set(bearer(ownerA)).expect(200);
    expect(commit.body).toMatchObject({ imported: 3, guardiansCreated: 1, guardiansLinked: 1 });
    await api(app).post(`/api/v1/tenant/students/import/${preview.body.jobId}/commit`).set(bearer(ownerA)).expect(409);

    const selim = await db.guardian.findFirstOrThrow({ where: { phone: "01755100100" }, include: { students: true } });
    expect(selim.students).toHaveLength(2);
    const mim = await db.student.findFirstOrThrow({ where: { fullName: "Mim Akter" } });
    expect(mim.dateOfBirth.toISOString().slice(0, 10)).toBe("2013-02-10");
    expect(await db.auditLog.count({ where: { action: "students.imported", targetId: preview.body.jobId } })).toBe(1);
  });

  it("cannot import into another tenant's academic year", async () => {
    const ownerB = (await login(app, "headmaster@ctg-model.test")).accessToken;
    await api(app).post("/api/v1/tenant/students/import/preview").set(bearer(ownerB)).send({ academicYearId: y2026.id, csv: `${header}\n,X,,2012-01-01,MALE,C8,A,1,2026-01-05,Y Z,FATHER,01755999999,,` }).expect(404);
  });
});
