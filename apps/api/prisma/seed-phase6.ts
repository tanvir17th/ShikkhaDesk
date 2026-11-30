/**
 * Phase 6 seed layer: portal logins (a student and a two-child guardian), bell schedules,
 * rooms, class routines, announcements with notifications, and admission applications in
 * every workflow state (one ready to convert).
 */
import { DEFAULT_ADMISSION_CHECKLIST } from "@shikkhadesk/shared";
import type { ControlPrismaClient } from "../src/database/prisma.factory.js";

type Tx = Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0];

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const PORTAL_GUARDIAN_NOTE = "Guardian portal login = the guardian's registered phone";

const BELLS = [
  { number: 1, startTime: "08:00", endTime: "08:45" },
  { number: 2, startTime: "08:45", endTime: "09:30" },
  { number: 3, startTime: "09:30", endTime: "10:15" },
  { number: 4, startTime: "10:15", endTime: "10:45", isBreak: true, label: "Tiffin" },
  { number: 5, startTime: "10:45", endTime: "11:30" },
  { number: 6, startTime: "11:30", endTime: "12:15" },
  { number: 7, startTime: "12:15", endTime: "13:00" },
];

export async function seedPhase6(db: ControlPrismaClient, passwordHash: () => Promise<string>) {
  if ((await db.period.count()) > 0) {
    console.log("Phase 6 seed skipped: bell schedules already present.");
    return;
  }
  const hash = await passwordHash();
  const logins: string[] = [];
  await db.$transaction(
    async (tx) => {
      for (const t of await tx.tenant.findMany({ where: { slug: { in: ["dhaka-ideal", "ctg-model"] } } })) {
        await seedTenant(tx, t.id, t.slug, hash, logins);
      }
    },
    { timeout: 300_000, maxWait: 10_000 },
  );
  console.log("Seeded Phase 6: routines, rooms, notices, admissions and portal logins:");
  for (const l of logins) console.log(`  ${l}`);
}

async function seedTenant(db: Tx, tenantId: string, slug: string, hash: string, logins: string[]) {
  const inst = await db.institution.findFirstOrThrow({ where: { tenantId } });
  const year = await db.academicYear.findFirstOrThrow({ where: { tenantId, isCurrent: true } });
  const owner = (await db.membership.findFirstOrThrow({ where: { tenantId, roles: { some: { role: { key: "TENANT_OWNER" } } } } })).userId;
  const roleId = async (key: string) => (await db.role.findFirstOrThrow({ where: { tenantId, key } })).id;

  // ── Bells & rooms ─────────────────────────────────────────────────────────
  await db.period.createMany({ data: BELLS.map((b) => ({ tenantId, institutionId: inst.id, label: null, isBreak: false, ...b })) });
  const campuses = await db.campus.findMany({ where: { tenantId } });
  const rooms = new Map<string, string[]>();
  for (const c of campuses) {
    const ids: string[] = [];
    for (const [i, code] of ["R101", "R102", "R103", "R201", "R202", "LAB1"].entries()) {
      ids.push((await db.room.create({ data: { tenantId, campusId: c.id, code, name: code === "LAB1" ? "Science lab" : `Room ${code.slice(1)}`, capacity: code === "LAB1" ? 30 : 45 + i } })).id);
    }
    rooms.set(c.id, ids);
  }

  // ── Routines for every section with students (teachers never double-booked) ──
  const sections = await db.section.findMany({ where: { tenantId, enrollments: { some: { status: "ACTIVE", academicYearId: year.id } } }, include: { class: true } });
  const busyTeacher = new Set<string>();
  const busyRoom = new Set<string>();
  for (const [si, s] of sections.entries()) {
    const subjects = (await db.classSubject.findMany({ where: { tenantId, classId: s.classId }, orderBy: { sortOrder: "asc" } })).map((x) => x.subjectId);
    if (!subjects.length) continue;
    const assignments = await db.teacherAssignment.findMany({ where: { tenantId, sectionId: s.id, academicYearId: year.id, subjectId: { not: null } } });
    const teacherFor = new Map(assignments.map((a) => [a.subjectId!, a.teacherId]));
    const campusRooms = rooms.get(s.campusId) ?? [];
    const homeRoom = campusRooms[si % Math.max(1, campusRooms.length - 1)] ?? null;
    let k = 0;
    for (const day of [0, 1, 2, 3, 4]) {
      for (const period of [1, 2, 3, 5, 6, 7]) {
        const subjectId = subjects[(k++ + day) % subjects.length]!;
        let teacherId = teacherFor.get(subjectId) ?? null;
        if (teacherId && busyTeacher.has(`${day}:${period}:${teacherId}`)) teacherId = null;
        let roomId = homeRoom;
        if (roomId && busyRoom.has(`${day}:${period}:${roomId}`)) roomId = null;
        await db.timetableEntry.create({ data: { tenantId, academicYearId: year.id, sectionId: s.id, dayOfWeek: day, period, subjectId, teacherId, roomId, createdById: owner } });
        if (teacherId) busyTeacher.add(`${day}:${period}:${teacherId}`);
        if (roomId) busyRoom.add(`${day}:${period}:${roomId}`);
      }
    }
  }

  // ── Portal logins ─────────────────────────────────────────────────────────
  const studentUser = await db.user.findUnique({ where: { phone: "01711000101" } });
  const studentMember = studentUser && (await db.membership.findFirst({ where: { tenantId, userId: studentUser.id } }));
  if (studentUser && studentMember) {
    const pick = await db.student.findFirst({
      where: { tenantId, userId: null, results: { some: { examClass: { resultStatus: "PUBLISHED" } } }, enrollments: { some: { status: "ACTIVE" } } },
      orderBy: { studentNo: "asc" },
    });
    if (pick) {
      await db.student.update({ where: { id: pick.id }, data: { userId: studentUser.id } });
      logins.push(`${slug}: student portal 01711000101 → ${pick.fullName} (${pick.studentNo})`);
    }
  }

  // A guardian with two children; their registered phone becomes their login.
  const siblings = await db.guardian.findMany({
    where: { tenantId, userId: null, students: { some: { student: { enrollments: { some: { status: "ACTIVE" } } } } } },
    include: { students: { include: { student: { include: { results: { where: { examClass: { resultStatus: "PUBLISHED" } }, select: { id: true } } } } } } },
  });
  const guardian =
    siblings.filter((g) => g.students.length >= 2).sort((a, b) => Number(b.students.some((s) => s.student.results.length)) - Number(a.students.some((s) => s.student.results.length)))[0] ??
    siblings[0];
  if (guardian) {
    const user = (await db.user.findUnique({ where: { phone: guardian.phone } })) ?? (await db.user.create({ data: { phone: guardian.phone, fullName: guardian.fullName, passwordHash: hash } }));
    const m = await db.membership.create({ data: { tenantId, userId: user.id, status: "ACTIVE", activatedAt: new Date() } });
    await db.membershipRole.create({ data: { tenantId, membershipId: m.id, roleId: await roleId("GUARDIAN"), scopeType: "INSTITUTION", institutionId: inst.id } });
    await db.guardian.update({ where: { id: guardian.id }, data: { userId: user.id } });
    logins.push(`${slug}: guardian portal ${guardian.phone} → ${guardian.fullName} (${guardian.students.length} children)`);
  }

  // ── Announcements + in-app notifications ──────────────────────────────────
  const portalUsers = async (studentIds?: string[]) => {
    const where = studentIds ? { id: { in: studentIds } } : { tenantId };
    const s = await db.student.findMany({ where: { ...where, userId: { not: null } }, select: { userId: true } });
    const g = await db.guardian.findMany({ where: { tenantId, userId: { not: null }, students: { some: { student: where } } }, select: { userId: true } });
    return { students: s.map((x) => x.userId!), guardians: g.map((x) => x.userId!) };
  };
  const staff = (await db.membership.findMany({ where: { tenantId, status: "ACTIVE", roles: { some: { role: { key: { notIn: ["STUDENT", "GUARDIAN"] } } } } }, select: { userId: true } })).map((x) => x.userId);
  const topClass = await db.schoolClass.findFirst({ where: { tenantId, enrollments: { some: { status: "ACTIVE" } } }, orderBy: { sortOrder: "desc" } });
  const notices: { title: string; body: string; audience: "EVERYONE" | "STAFF" | "GUARDIANS"; classId?: string; pinned?: boolean; at: string }[] = [
    { title: "Winter vacation: 20 Dec – 1 Jan", body: "The institution will remain closed for winter vacation from 20 December to 1 January. Classes resume on 2 January.", audience: "EVERYONE", pinned: true, at: "2026-11-25" },
    { title: "Annual exam invigilation duties", body: "Invigilation rosters for the annual examination are posted in the staff room. Please confirm by Thursday.", audience: "STAFF", at: "2026-11-26" },
    ...(topClass ? [{ title: `Parent–teacher meeting — ${topClass.name}`, body: "Guardians are invited to discuss half-yearly results on Saturday, 5 December, 10:00 – 12:00.", audience: "GUARDIANS" as const, classId: topClass.id, at: "2026-11-28" }] : []),
  ];
  for (const n of notices) {
    const a = await db.announcement.create({
      data: { tenantId, institutionId: inst.id, title: n.title, body: n.body, audience: n.audience, classId: n.classId ?? null, pinned: n.pinned ?? false, publishedAt: d(n.at), createdById: owner },
    });
    const targetIds = n.classId ? (await db.enrollment.findMany({ where: { tenantId, classId: n.classId, status: "ACTIVE" }, select: { studentId: true } })).map((e) => e.studentId) : undefined;
    const portal = await portalUsers(targetIds);
    const recipients = new Set<string>([
      ...(n.audience !== "GUARDIANS" ? staff.filter(() => n.audience !== "GUARDIANS") : []),
      ...(n.audience === "EVERYONE" ? portal.students : []),
      ...(n.audience !== "STAFF" ? portal.guardians : []),
    ]);
    recipients.delete(owner);
    if (recipients.size) {
      await db.notification.createMany({
        data: [...recipients].map((userId) => ({ tenantId, userId, kind: "announcement", title: n.title, body: n.body.slice(0, 280), link: `/notices/${a.id}`, announcementId: a.id, createdAt: d(n.at) })),
      });
    }
    await db.announcement.update({ where: { id: a.id }, data: { recipients: recipients.size } });
  }

  // ── Admission applications in every state ─────────────────────────────────
  const classes = await db.schoolClass.findMany({ where: { tenantId, isActive: true }, orderBy: { sortOrder: "asc" } });
  const entry = classes[0]!;
  const apps: { name: string; phone: string; status: "SUBMITTED" | "SHORTLISTED" | "WAITLISTED" | "OFFERED" | "ACCEPTED" | "REJECTED"; online?: boolean; docs?: "all" | "some" }[] = [
    { name: "Ayaan Rahman", phone: "01712345601", status: "SUBMITTED", online: true },
    { name: "Nabila Haque", phone: "01712345602", status: "SUBMITTED" },
    { name: "Sadia Islam", phone: "01712345603", status: "SHORTLISTED", docs: "some" },
    { name: "Rifat Hossain", phone: "01712345604", status: "WAITLISTED" },
    { name: "Tahsin Ahmed", phone: "01712345605", status: "OFFERED", docs: "some" },
    { name: "Maliha Akter", phone: "01712345606", status: "ACCEPTED", docs: "all" },
    { name: "Imran Kabir", phone: "01712345607", status: "REJECTED", online: true },
  ];
  const path: Record<string, string[]> = {
    SUBMITTED: [], SHORTLISTED: ["SHORTLISTED"], WAITLISTED: ["WAITLISTED"], OFFERED: ["SHORTLISTED", "OFFERED"],
    ACCEPTED: ["SHORTLISTED", "OFFERED", "ACCEPTED"], REJECTED: ["REJECTED"],
  };
  let n = 0;
  for (const a of apps) {
    const number = `ADM-2026-${String(++n).padStart(6, "0")}`;
    const created = await db.admissionApplication.create({
      data: {
        tenantId, institutionId: inst.id, academicYearId: year.id, classId: entry.id, number, source: a.online ? "ONLINE" : "STAFF",
        fullName: a.name, dateOfBirth: d("2020-03-14"), gender: n % 2 ? "MALE" : "FEMALE", previousSchool: "Sunflower Kindergarten",
        guardianName: `${a.name.split(" ")[1]} (guardian)`, guardianPhone: a.phone.replace("0171", slug === "ctg-model" ? "0191" : "0171"), guardianRelationship: "FATHER",
        createdById: a.online ? null : owner, submittedAt: d(`2026-11-${String(10 + n).padStart(2, "0")}`),
        documents: { create: DEFAULT_ADMISSION_CHECKLIST.map((c) => ({ kind: c.kind, required: c.required })) },
        history: { create: { fromStatus: null, toStatus: "SUBMITTED", note: a.online ? "Submitted online" : "Entered by staff", changedById: a.online ? null : owner, changedAt: d(`2026-11-${String(10 + n).padStart(2, "0")}`) } },
      },
      include: { documents: true },
    });
    if (a.docs) {
      for (const doc of created.documents.filter((x) => x.required && (a.docs === "all" || x.kind === "BIRTH_CERTIFICATE"))) {
        await db.admissionDocument.update({ where: { id: doc.id }, data: { status: "VERIFIED", verifiedById: owner, verifiedAt: d("2026-11-20"), note: "Original seen" } });
      }
    }
    let from = "SUBMITTED";
    for (const to of path[a.status]!) {
      // The workflow trigger requires the history row first, in the same transaction.
      await db.admissionStatusHistory.create({ data: { tenantId, applicationId: created.id, fromStatus: from as "SUBMITTED", toStatus: to as "SUBMITTED", note: to === "REJECTED" ? "Seats full for this class" : `Moved to ${to.toLowerCase()}`, changedById: owner } });
      await db.admissionApplication.update({ where: { id: created.id }, data: { status: to as "SUBMITTED", decisionNote: to === "REJECTED" ? "Seats full for this class" : null } });
      from = to;
    }
  }
  await db.tenantCounter.upsert({ where: { tenantId_key: { tenantId, key: "admission:2026" } }, create: { tenantId, key: "admission:2026", value: n }, update: { value: n } });
}
