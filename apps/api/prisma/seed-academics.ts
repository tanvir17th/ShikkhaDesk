/**
 * Phase 3 seed layer: institution profiles, departments, calendar, classes, sections,
 * subjects, BD GPA-5 grading, staff with teaching assignments, students with guardians
 * (including siblings) and two years of enrollment history. Deterministic.
 */
import { BD_GPA5_BANDS } from "@shikkhadesk/shared";
import type { ControlPrismaClient } from "../src/database/prisma.factory.js";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const FIRST_M = ["Arif", "Tanvir", "Rakib", "Imran", "Sabbir", "Rafi", "Shuvo", "Fahim", "Nayeem", "Sakib", "Mahin", "Tahsin"];
const FIRST_F = ["Nusrat", "Sadia", "Farzana", "Mehjabin", "Tahmina", "Anika", "Lamia", "Raisa", "Nabila", "Sumaiya", "Tasnim", "Ishrat"];
const FIRST_BN: Record<string, string> = {
  Arif: "আরিফ", Tanvir: "তানভীর", Rakib: "রাকিব", Imran: "ইমরান", Sabbir: "সাব্বির", Rafi: "রাফি", Shuvo: "শুভ", Fahim: "ফাহিম", Nayeem: "নাঈম", Sakib: "সাকিব", Mahin: "মাহিন", Tahsin: "তাহসিন",
  Nusrat: "নুসরাত", Sadia: "সাদিয়া", Farzana: "ফারজানা", Mehjabin: "মেহজাবিন", Tahmina: "তাহমিনা", Anika: "আনিকা", Lamia: "লামিয়া", Raisa: "রাইসা", Nabila: "নাবিলা", Sumaiya: "সুমাইয়া", Tasnim: "তাসনিম", Ishrat: "ইশরাত",
};
const LAST = [["Hossain", "হোসেন"], ["Rahman", "রহমান"], ["Ahmed", "আহমেদ"], ["Chowdhury", "চৌধুরী"], ["Islam", "ইসলাম"], ["Karim", "করিম"], ["Sarkar", "সরকার"], ["Das", "দাস"]] as const;
const FATHER = ["Abdul", "Mohammad", "Golam", "Shahidul", "Nurul", "Kamal", "Jamal", "Habibur"];

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

const SUBJECTS: [string, string, string, "COMPULSORY" | "ELECTIVE" | "OPTIONAL" | "RELIGIOUS"][] = [
  ["BAN1", "Bangla 1st Paper", "বাংলা ১ম পত্র", "COMPULSORY"],
  ["BAN2", "Bangla 2nd Paper", "বাংলা ২য় পত্র", "COMPULSORY"],
  ["ENG1", "English 1st Paper", "ইংরেজি ১ম পত্র", "COMPULSORY"],
  ["ENG2", "English 2nd Paper", "ইংরেজি ২য় পত্র", "COMPULSORY"],
  ["MATH", "Mathematics", "গণিত", "COMPULSORY"],
  ["GSCI", "General Science", "সাধারণ বিজ্ঞান", "COMPULSORY"],
  ["BGS", "Bangladesh & Global Studies", "বাংলাদেশ ও বিশ্বপরিচয়", "COMPULSORY"],
  ["ICT", "Information & Communication Technology", "তথ্য ও যোগাযোগ প্রযুক্তি", "COMPULSORY"],
  ["REL", "Religion & Moral Education", "ধর্ম ও নৈতিক শিক্ষা", "RELIGIOUS"],
  ["PHY", "Physics", "পদার্থবিজ্ঞান", "ELECTIVE"],
  ["CHEM", "Chemistry", "রসায়ন", "ELECTIVE"],
  ["BIO", "Biology", "জীববিজ্ঞান", "ELECTIVE"],
  ["HMATH", "Higher Mathematics", "উচ্চতর গণিত", "OPTIONAL"],
  ["ACC", "Accounting", "হিসাববিজ্ঞান", "ELECTIVE"],
  ["FIN", "Finance & Banking", "ফিন্যান্স ও ব্যাংকিং", "ELECTIVE"],
  ["ECON", "Economics", "অর্থনীতি", "ELECTIVE"],
  ["CIV", "Civics & Citizenship", "পৌরনীতি ও নাগরিকতা", "ELECTIVE"],
  ["HIST", "History", "ইতিহাস", "ELECTIVE"],
];
const CORE = ["BAN1", "BAN2", "ENG1", "ENG2", "MATH", "GSCI", "BGS", "ICT", "REL"];
const HSC_CORE = ["BAN1", "BAN2", "ENG1", "ENG2", "ICT"];

export async function seedAcademics(db: ControlPrismaClient) {
  if ((await db.academicYear.count()) > 0) {
    console.log("Academic seed skipped: academic data already present.");
    return;
  }
  const tenants = await db.tenant.findMany({ where: { slug: { in: ["dhaka-ideal", "ctg-model"] } } });
  for (const t of tenants) await seedTenant(db, t.id, t.slug);
  console.log("Seeded institution profiles, calendars, classes, subjects, grading, staff and students.");
}

async function seedTenant(db: ControlPrismaClient, tenantId: string, slug: string) {
  const isDic = slug === "dhaka-ideal";
  const random = rng(isDic ? 7 : 11);
  const inst = await db.institution.findFirstOrThrow({ where: { tenantId } });
  const campuses = await db.campus.findMany({ where: { tenantId }, orderBy: { code: "desc" } }); // MOT, MIR | AGR
  await db.institution.update({
    where: { id: inst.id },
    data: isDic
      ? { type: "SCHOOL_AND_COLLEGE", eiin: "108264", phone: "01711000900", email: "info@dhaka-ideal.test", addressLine: "Motijheel C/A, Dhaka 1000", district: "Dhaka" }
      : { eiin: "104512", phone: "01811000900", email: "office@ctg-model.test", addressLine: "Agrabad C/A, Chattogram 4100", district: "Chattogram" },
  });

  const depts = await Promise.all(
    (isDic ? [["SCI", "Science", "বিজ্ঞান"], ["HUM", "Humanities", "মানবিক"], ["BUS", "Business Studies", "ব্যবসায় শিক্ষা"], ["ADM", "Administration", "প্রশাসন"]] : [["ACA", "Academic", "একাডেমিক"], ["ADM", "Administration", "প্রশাসন"]]).map(([code, name, nameBn]) =>
      db.department.create({ data: { tenantId, institutionId: inst.id, code: code!, name: name!, nameBn } }),
    ),
  );

  // ── Calendar ──
  const y2025 = await db.academicYear.create({ data: { tenantId, institutionId: inst.id, name: "2025", startDate: d("2025-01-01"), endDate: d("2025-12-31") } });
  const y2026 = await db.academicYear.create({ data: { tenantId, institutionId: inst.id, name: "2026", startDate: d("2026-01-01"), endDate: d("2026-12-31"), isCurrent: true } });
  for (const y of [y2025, y2026]) {
    await db.term.createMany({
      data: [
        { tenantId, academicYearId: y.id, sequence: 1, name: "Half-Yearly", nameBn: "অর্ধবার্ষিক", startDate: d(`${y.name}-01-01`), endDate: d(`${y.name}-06-30`) },
        { tenantId, academicYearId: y.id, sequence: 2, name: "Annual", nameBn: "বার্ষিক", startDate: d(`${y.name}-07-01`), endDate: d(`${y.name}-12-31`) },
      ],
    });
  }

  // ── Subjects ──
  const subjects = new Map<string, string>();
  for (const [code, name, nameBn, type] of SUBJECTS) {
    const s = await db.subject.create({ data: { tenantId, institutionId: inst.id, code, name, nameBn, type } });
    subjects.set(code, s.id);
  }

  // ── Classes + sections + subject mapping ──
  const bn = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯", "১০"];
  const classDefs = isDic
    ? [
        ...[6, 7, 8, 9, 10].map((n) => ({ code: `C${n}`, name: `Class ${n}`, nameBn: `${bn[n]} শ্রেণি`, level: n <= 8 ? "JUNIOR_SECONDARY" : "SECONDARY", stream: "GENERAL", sortOrder: n, subjects: n >= 9 ? [...CORE, "PHY", "CHEM", "BIO", "HMATH"] : CORE })),
        { code: "XI-SCI", name: "HSC Science (XI)", nameBn: "এইচএসসি বিজ্ঞান (একাদশ)", level: "HIGHER_SECONDARY", stream: "SCIENCE", sortOrder: 11, subjects: [...HSC_CORE, "PHY", "CHEM", "BIO", "HMATH"] },
        { code: "XI-BUS", name: "HSC Business Studies (XI)", nameBn: "এইচএসসি ব্যবসায় শিক্ষা (একাদশ)", level: "HIGHER_SECONDARY", stream: "BUSINESS_STUDIES", sortOrder: 12, subjects: [...HSC_CORE, "ACC", "FIN", "ECON"] },
        { code: "XI-HUM", name: "HSC Humanities (XI)", nameBn: "এইচএসসি মানবিক (একাদশ)", level: "HIGHER_SECONDARY", stream: "HUMANITIES", sortOrder: 13, subjects: [...HSC_CORE, "ECON", "CIV", "HIST"] },
      ]
    : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ code: `C${n}`, name: `Class ${n}`, nameBn: `${bn[n]} শ্রেণি`, level: n <= 5 ? "PRIMARY" : n <= 8 ? "JUNIOR_SECONDARY" : "SECONDARY", stream: "GENERAL", sortOrder: n, subjects: n <= 5 ? ["BAN1", "ENG1", "MATH", "GSCI", "BGS", "REL"] : CORE }));

  const sections: { id: string; classId: string; classCode: string; campusId: string; name: string }[] = [];
  const classIds = new Map<string, string>();
  for (const c of classDefs) {
    const klass = await db.schoolClass.create({
      data: { tenantId, institutionId: inst.id, code: c.code, name: c.name, nameBn: c.nameBn, level: c.level as never, stream: c.stream as never, sortOrder: c.sortOrder },
    });
    classIds.set(c.code, klass.id);
    await db.classSubject.createMany({ data: c.subjects.map((code, i) => ({ tenantId, classId: klass.id, subjectId: subjects.get(code)!, isOptional: code === "HMATH", sortOrder: i })) });
    const sectionCampuses = isDic && !c.code.startsWith("XI") ? [["A", campuses[0]!], ["B", campuses[1]!]] as const : [["A", campuses[0]!]] as const;
    for (const [name, campus] of sectionCampuses) {
      const s = await db.section.create({ data: { tenantId, classId: klass.id, campusId: campus.id, name, nameBn: name === "A" ? "ক" : "খ", capacity: 45 } });
      sections.push({ id: s.id, classId: klass.id, classCode: c.code, campusId: campus.id, name });
    }
  }

  // ── Grading: BD GPA-5, published v1 ──
  const scale = await db.gradingScale.create({ data: { tenantId, institutionId: inst.id, code: "BD-GPA5", name: "Bangladesh GPA 5.00 (SSC/HSC)", maxGradePoint: 5 } });
  const v1 = await db.gradingScaleVersion.create({ data: { tenantId, gradingScaleId: scale.id, version: 1, effectiveFrom: d("2025-01-01"), notes: "Board-standard bands" } });
  await db.gradeBand.createMany({ data: BD_GPA5_BANDS.map((b) => ({ tenantId, versionId: v1.id, letter: b.letter, minPercent: b.minPercent, gradePoint: b.gradePoint, isPass: b.isPass })) });
  await db.gradingScaleVersion.update({ where: { id: v1.id }, data: { status: "PUBLISHED", publishedAt: new Date() } });

  // ── Staff ──
  const staffDefs = isDic
    ? [
        ["Prof. Kamrul Hasan", "Principal", "ADM", 0, false, "principal@dhaka-ideal.test"],
        ["Rahima Akter", "Senior Teacher", "SCI", 0, true, "rahima.akter@example.test", "Physics"],
        ["Mahbubur Rahman", "Assistant Teacher", "SCI", 0, true, null, "Mathematics"],
        ["Shirin Sultana", "Assistant Teacher", "HUM", 1, true, null, "Bangla"],
        ["Kazi Nazmul", "Lecturer", "BUS", 0, true, null, "Accounting"],
        ["Abdul Mannan", "Accountant", "ADM", 0, false, "accounts@dhaka-ideal.test"],
      ]
    : [
        ["Nasrin Sultana", "Headmaster", "ADM", 0, false, "headmaster@ctg-model.test"],
        ["Rahima Akter", "Assistant Teacher", "ACA", 0, true, "rahima.akter@example.test", "Science"],
        ["Mizanur Rahman", "Assistant Teacher", "ACA", 0, true, null, "English"],
      ];
  const teachers: { id: string; specialization: string; campusId: string }[] = [];
  let empNo = 0;
  for (const [fullName, designation, deptCode, campusIdx, isTeacher, email, specialization] of staffDefs as [string, string, string, number, boolean, string | null, string?][]) {
    const user = email ? await db.user.findUnique({ where: { email }, select: { id: true } }) : null;
    const campus = campuses[campusIdx]!;
    const e = await db.employee.create({
      data: {
        tenantId, employeeNo: `EMP-${String(++empNo).padStart(5, "0")}`, fullName, designation, departmentId: depts.find((x) => x.code === deptCode)!.id, campusId: campus.id,
        phone: `01${isDic ? 7 : 8}22${String(empNo).padStart(6, "0")}`, email, joinDate: d(`20${10 + empNo}-01-15`), userId: user?.id ?? null,
        status: fullName === "Mizanur Rahman" ? "RESIGNED" : "ACTIVE",
      },
    });
    if (isTeacher) teachers.push({ id: (await db.teacherProfile.create({ data: { tenantId, employeeId: e.id, specialization, qualification: "M.Sc." } })).id, specialization: specialization!, campusId: campus.id });
  }
  await db.tenantCounter.create({ data: { tenantId, key: "employee", value: empNo } });

  // Assignments for 2026: class teacher + one subject per teacher on their campus.
  const subjectFor: Record<string, string> = { Physics: "PHY", Mathematics: "MATH", Bangla: "BAN1", Accounting: "ACC", Science: "GSCI", English: "ENG1" };
  for (const [i, t] of teachers.entries()) {
    // Skip sections the seed leaves empty (DIC Class 6, CMS Class 1) so class teachers have students.
    const own = sections.filter((s) => s.campusId === t.campusId && !["C6", "C1"].includes(s.classCode) && (subjectFor[t.specialization] !== "ACC" ? true : s.classCode === "XI-BUS"));
    const classSection = own[i % own.length];
    if (!classSection) continue;
    await db.teacherAssignment.create({ data: { tenantId, teacherId: t.id, academicYearId: y2026.id, sectionId: classSection.id, role: "CLASS_TEACHER", effectiveFrom: d("2026-01-01") } });
    const subjectId = subjects.get(subjectFor[t.specialization]!)!;
    for (const s of own.filter((x) => x.classCode !== classSection.classCode).slice(0, 2).concat(classSection)) {
      const mapped = await db.classSubject.findFirst({ where: { classId: s.classId, subjectId } });
      if (mapped) {
        await db.teacherAssignment.create({ data: { tenantId, teacherId: t.id, academicYearId: y2026.id, sectionId: s.id, subjectId, role: "SUBJECT_TEACHER", effectiveFrom: d("2026-01-01") } }).catch(() => undefined);
      }
    }
  }

  // ── Students + guardians + enrollment history ──
  const total = isDic ? 48 : 14;
  let seq = 0;
  const rollBySection = new Map<string, number>();
  const guardians: { id: string; last: string }[] = [];
  const enrollable = sections.filter((s) => (isDic ? !["C6"].includes(s.classCode) : s.classCode !== "C1") && !s.classCode.startsWith("XI"));
  const hscSections = sections.filter((s) => s.classCode.startsWith("XI"));
  for (let i = 0; i < total; i++) {
    const female = random() < 0.5;
    const first = (female ? FIRST_F : FIRST_M)[Math.floor(random() * 12)]!;
    const [last, lastBn] = LAST[Math.floor(random() * LAST.length)]!;
    const section = i < (isDic ? 6 : 0) ? hscSections[i % hscSections.length]! : enrollable[i % enrollable.length]!;
    const classNo = Number(section.classCode.replace(/\D/g, "")) || 11;
    const roll = (rollBySection.get(section.id) ?? 0) + 1;
    rollBySection.set(section.id, roll);

    // Every 6th student is a sibling of the previous one (same guardian).
    let guardianId: string;
    if (i % 6 === 5 && guardians.length) {
      guardianId = guardians.at(-1)!.id;
    } else {
      const g = await db.guardian.create({
        data: { tenantId, fullName: `${FATHER[Math.floor(random() * FATHER.length)]} ${last}`, phone: `01${isDic ? 7 : 9}${String(31000000 + i * 137).padStart(8, "0")}`, occupation: ["Business", "Service", "Teacher", "Doctor", "Farmer"][i % 5] },
      });
      guardianId = g.id;
      guardians.push({ id: g.id, last });
    }
    const studentNo = `STU-2025-${String(++seq).padStart(5, "0")}`;
    const s = await db.student.create({
      data: {
        tenantId, institutionId: inst.id, studentNo,
        fullName: `${first} ${last}`, fullNameBn: `${FIRST_BN[first]} ${lastBn}`,
        dateOfBirth: d(`${2026 - (classNo + 5)}-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 27)).padStart(2, "0")}`),
        gender: female ? "FEMALE" : "MALE", bloodGroup: ["A+", "B+", "O+", "AB+", "O-"][i % 5], religion: i % 9 === 0 ? "HINDUISM" : "ISLAM",
        presentAddress: isDic ? `House ${10 + i}, Road ${1 + (i % 9)}, ${i % 2 ? "Mirpur" : "Motijheel"}, Dhaka` : `Road ${1 + (i % 9)}, Agrabad, Chattogram`,
        status: "ACTIVE", admissionDate: d("2025-01-05"),
      },
    });
    await db.studentStatusHistory.create({ data: { tenantId, studentId: s.id, toStatus: "ACTIVE", reason: "Admitted", effectiveDate: d("2025-01-05") } });
    await db.studentGuardian.create({ data: { tenantId, studentId: s.id, guardianId, relationship: "FATHER", isPrimary: true } });
    await db.emergencyContact.create({ data: { tenantId, studentId: s.id, name: `Uncle ${last}`, relationship: "Uncle", phone: `0155${String(5000000 + i).padStart(7, "0")}` } });

    // History: 2025 in the previous class (promoted), 2026 current — except new class-1 / HSC starters.
    const prevClass = section.classCode.startsWith("XI") ? null : `C${classNo - 1}`;
    const prevSection = prevClass ? sections.find((x) => x.classCode === prevClass && x.name === section.name) : null;
    let previousEnrollmentId: string | undefined;
    if (prevSection) {
      const e = await db.enrollment.create({
        data: { tenantId, studentId: s.id, academicYearId: y2025.id, classId: prevSection.classId, sectionId: prevSection.id, rollNo: roll, enrolledOn: d("2025-01-05"), status: "ACTIVE" },
      });
      await db.enrollment.update({ where: { id: e.id }, data: { status: "PROMOTED", endedOn: d("2025-12-31") } });
      previousEnrollmentId = e.id;
    }
    await db.enrollment.create({
      data: { tenantId, studentId: s.id, academicYearId: y2026.id, classId: section.classId, sectionId: section.id, rollNo: roll, enrolledOn: d("2026-01-01"), previousEnrollmentId },
    });
  }
  await db.tenantCounter.create({ data: { tenantId, key: "student:2025", value: seq } });

  // One alumnus and one applicant for lifecycle variety.
  const alum = await db.student.findFirstOrThrow({ where: { tenantId }, orderBy: { studentNo: "desc" } });
  const open = await db.enrollment.findFirstOrThrow({ where: { studentId: alum.id, status: "ACTIVE" } });
  await db.enrollment.update({ where: { id: open.id }, data: { status: "TRANSFERRED_OUT", endedOn: d("2026-03-31") } });
  await db.student.update({ where: { id: alum.id }, data: { status: "TRANSFERRED" } });
  await db.studentStatusHistory.create({ data: { tenantId, studentId: alum.id, fromStatus: "ACTIVE", toStatus: "TRANSFERRED", reason: "Family relocated", effectiveDate: d("2026-03-31") } });
}
