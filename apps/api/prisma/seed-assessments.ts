/**
 * Phase 4 seed layer: a month of submitted attendance for both tenants, and a Half-Yearly
 * exam for Dhaka Ideal College whose Class 10 results are PUBLISHED (C9 still in entry).
 */
import { computeStudentResult, rankResults, type EngineMark, type EngineSubject } from "@shikkhadesk/shared";
import type { ControlPrismaClient } from "../src/database/prisma.factory.js";

type Tx = Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0];

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

export async function seedAssessments(db: ControlPrismaClient) {
  if ((await db.attendanceSession.count()) > 0 || (await db.exam.count()) > 0) {
    console.log("Assessment seed skipped: attendance/exams already present.");
    return;
  }
  // One transaction: a failure leaves no partial (and, once submitted, undeletable) data.
  await db.$transaction(
    async (tx) => {
      const tenants = await tx.tenant.findMany({ where: { slug: { in: ["dhaka-ideal", "ctg-model"] } } });
      for (const t of tenants) await seedAttendance(tx, t.id);
      const dic = tenants.find((t) => t.slug === "dhaka-ideal");
      if (dic) await seedExam(tx, dic.id);
    },
    { timeout: 300_000, maxWait: 10_000 },
  );
  console.log("Seeded attendance (November 2026) and the Half-Yearly 2026 exam.");
}

async function seedAttendance(db: Tx, tenantId: string) {
  const random = rng(tenantId.charCodeAt(5) + 3);
  const year = await db.academicYear.findFirstOrThrow({ where: { tenantId, name: "2026" } });
  const sections = await db.section.findMany({ where: { tenantId }, include: { class: true } });
  const takenBy = (await db.membership.findFirstOrThrow({ where: { tenantId, roles: { some: { role: { key: "TENANT_OWNER" } } } } })).userId;
  // Bangladeshi school week: Sunday–Thursday.
  const days: string[] = [];
  for (let day = 1; day <= 29; day++) {
    const iso = `2026-11-${String(day).padStart(2, "0")}`;
    const dow = d(iso).getUTCDay();
    if (dow !== 5 && dow !== 6) days.push(iso);
  }
  for (const s of sections) {
    const roster = await db.enrollment.findMany({ where: { sectionId: s.id, academicYearId: year.id } });
    if (!roster.length) continue;
    for (const iso of days) {
      const date = d(iso);
      const onRoll = roster.filter((e) => e.enrolledOn <= date && (!e.endedOn || e.endedOn >= date));
      if (!onRoll.length) continue;
      const session = await db.attendanceSession.create({
        data: { tenantId, academicYearId: year.id, campusId: s.campusId, classId: s.classId, sectionId: s.id, date, takenById: takenBy },
      });
      await db.attendanceRecord.createMany({
        data: onRoll.map((e) => {
          const r = random();
          return { tenantId, sessionId: session.id, studentId: e.studentId, enrollmentId: e.id, status: r < 0.86 ? "PRESENT" : r < 0.93 ? "ABSENT" : r < 0.98 ? "LATE" : "EXCUSED" };
        }),
      });
      await db.attendanceSession.update({ where: { id: session.id }, data: { status: "SUBMITTED", submittedAt: new Date(`${iso}T03:30:00.000Z`) } });
    }
  }
}

async function seedExam(db: Tx, tenantId: string) {
  const random = rng(97);
  const inst = await db.institution.findFirstOrThrow({ where: { tenantId } });
  const year = await db.academicYear.findFirstOrThrow({ where: { tenantId, name: "2026" } });
  const term = await db.term.findFirstOrThrow({ where: { academicYearId: year.id, sequence: 1 } });
  const version = await db.gradingScaleVersion.findFirstOrThrow({ where: { tenantId, status: "PUBLISHED" }, include: { bands: true, gradingScale: true } });
  const owner = (await db.membership.findFirstOrThrow({ where: { tenantId, roles: { some: { role: { key: "TENANT_OWNER" } } } } })).userId;
  const exam = await db.exam.create({
    data: { tenantId, institutionId: inst.id, academicYearId: year.id, termId: term.id, code: "HY-2026", name: "Half-Yearly Examination 2026", nameBn: "অর্ধবার্ষিক পরীক্ষা ২০২৬", startDate: d("2026-06-10"), endDate: d("2026-06-25"), gradingVersionId: version.id, createdById: owner },
  });
  const plan: Record<string, "publish" | "draft-complete" | "partial"> = { C10: "publish", "XI-SCI": "draft-complete", C9: "partial" };
  for (const [code, mode] of Object.entries(plan)) {
    const klass = await db.schoolClass.findFirstOrThrow({ where: { institutionId: inst.id, code }, include: { subjects: { orderBy: { sortOrder: "asc" }, include: { subject: true } } } });
    const ec = await db.examClass.create({ data: { tenantId, examId: exam.id, classId: klass.id } });
    const engineSubjects: EngineSubject[] = [];
    for (const cs of klass.subjects) {
      const es = await db.examSubject.create({ data: { tenantId, examClassId: ec.id, subjectId: cs.subjectId, isOptional: cs.isOptional, sortOrder: cs.sortOrder } });
      const cq = await db.assessmentComponent.create({ data: { tenantId, examSubjectId: es.id, code: "CQ", name: "Creative (CQ)", maxMarks: 70, passMarks: 23, weight: 70, sortOrder: 0 } });
      const mcq = await db.assessmentComponent.create({ data: { tenantId, examSubjectId: es.id, code: "MCQ", name: "Multiple choice", maxMarks: 30, passMarks: 10, weight: 30, sortOrder: 1 } });
      engineSubjects.push({ examSubjectId: es.id, subjectId: cs.subjectId, code: cs.subject.code, name: cs.subject.name, isOptional: cs.isOptional, components: [
        { id: cq.id, code: "CQ", maxMarks: 70, passMarks: 23, weight: 70 },
        { id: mcq.id, code: "MCQ", maxMarks: 30, passMarks: 10, weight: 30 },
      ] });
    }
    const roster = await db.enrollment.findMany({ where: { classId: klass.id, academicYearId: year.id, OR: [{ endedOn: null }, { endedOn: { gte: exam.startDate } }] } });
    const marksByStudent = new Map<string, Map<string, EngineMark>>();
    for (const [si, e] of roster.entries()) {
      const ability = 0.45 + random() * 0.5;
      const mm = new Map<string, EngineMark>();
      for (const [ji, s] of engineSubjects.entries()) {
        if (mode === "partial" && ji >= engineSubjects.length - 3 && si % 2 === 0) continue; // still being entered
        const absent = random() < 0.015;
        for (const c of s.components) {
          const value = absent ? null : Math.min(c.maxMarks, Math.max(0, Math.round(c.maxMarks * Math.min(1, ability + (random() - 0.5) * 0.3))));
          mm.set(c.id, { value, isAbsent: absent });
          await db.mark.create({ data: { tenantId, componentId: c.id, studentId: e.studentId, enrollmentId: e.id, value, isAbsent: absent, enteredById: owner } });
        }
      }
      marksByStudent.set(e.studentId, mm);
    }
    if (mode === "partial") continue;
    const bands = version.bands.map((b) => ({ letter: b.letter, minPercent: b.minPercent.toNumber(), gradePoint: b.gradePoint.toNumber(), isPass: b.isPass }));
    const rows = roster.map((e) => ({ e, o: computeStudentResult(engineSubjects, marksByStudent.get(e.studentId)!, bands, { maxGradePoint: version.gradingScale.maxGradePoint.toNumber() }) }));
    const ranked = rankResults(rows.map((r) => ({ ...r, gpa: r.o.gpa, totalObtained: r.o.totalObtained, isPass: r.o.isPass })));
    await db.result.createMany({
      data: ranked.map((r) => ({
        tenantId, examClassId: ec.id, studentId: r.e.studentId, enrollmentId: r.e.id, gradingVersionId: version.id, totalObtained: r.o.totalObtained, totalFull: r.o.totalFull,
        percentage: r.o.percentage, gpa: r.o.gpa, letter: r.o.letter, isPass: r.o.isPass, rank: r.rank, subjects: r.o.subjects as never,
      })),
    });
    await db.$executeRaw`UPDATE exam_classes SET results_computed_at = clock_timestamp() WHERE id = ${ec.id}::uuid`;
    if (mode === "publish") {
      const at = new Date("2026-07-05T05:00:00.000Z");
      await db.examClass.update({ where: { id: ec.id }, data: { resultStatus: "REVIEWED", reviewedById: owner, reviewedAt: at } });
      await db.examClass.update({ where: { id: ec.id }, data: { resultStatus: "APPROVED", approvedById: owner, approvedAt: at } });
      await db.examClass.update({ where: { id: ec.id }, data: { resultStatus: "PUBLISHED", publishedById: owner, publishedAt: at } });
    }
  }
}
