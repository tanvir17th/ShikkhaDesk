import { Injectable } from "@nestjs/common";
import { findTimetableConflicts, type periodRowSchema, type roomSchema, type roomUpdateSchema, type TimetableEntryInput } from "@shikkhadesk/shared";
import type { z } from "zod";
import { myTeachingSections } from "../academic/teaching-scope.js";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import type { AppTx } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";

type PeriodInput = z.infer<typeof periodRowSchema>;

const ENTRY_INCLUDE = {
  subject: { select: { id: true, code: true, name: true, nameBn: true } },
  teacher: { select: { id: true, employee: { select: { fullName: true, fullNameBn: true } } } },
  room: { select: { id: true, code: true, name: true } },
  section: { select: { id: true, name: true, class: { select: { id: true, name: true, nameBn: true } } } },
} as const;

/** FR-044 – FR-046: bell schedule, rooms and the class routine with conflict detection. */
@Injectable()
export class TimetableService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  // ── Rooms & periods ─────────────────────────────────────────────────────────
  rooms(p: Principal, campusId?: string, activeOnly = false) {
    return this.db.run(async (tx) =>
      serialize(
        await tx.room.findMany({
          where: { campusId, ...(activeOnly ? { isActive: true } : {}) },
          orderBy: [{ campusId: "asc" }, { code: "asc" }],
          include: { campus: { select: { name: true, institutionId: true } }, _count: { select: { entries: true } } },
        }),
      ),
    );
  }

  /** Edit or (de)activate a room. A deactivated room keeps its routine history but can't be booked. */
  async updateRoom(p: Principal, id: string, input: z.infer<typeof roomUpdateSchema>) {
    return this.db.run(async (tx) => {
      const room = await tx.room.findUnique({ where: { id }, include: { campus: { select: { institutionId: true } } } });
      if (!room) throw new AppException("NOT_FOUND", "Room not found.");
      assertCan(p, "timetable.manage", { institutionId: room.campus.institutionId, campusId: room.campusId });
      const updated = await tx.room.update({ where: { id }, data: input });
      await this.audit.inTenant(tx, {
        tenantId: room.tenantId, action: input.isActive === false ? "timetable.room_deactivated" : "timetable.room_updated", targetType: "room", targetId: id,
        metadata: { changed: Object.keys(input), code: updated.code },
      });
      return serialize(updated);
    });
  }

  async createRoom(p: Principal, input: z.infer<typeof roomSchema>) {
    return this.db.run(async (tx) => {
      const campus = await tx.campus.findUnique({ where: { id: input.campusId } });
      if (!campus) throw new AppException("NOT_FOUND", "Campus not found.");
      assertCan(p, "timetable.manage", { institutionId: campus.institutionId, campusId: campus.id });
      const room = await tx.room.create({ data: { ...input, capacity: input.capacity ?? null, tenantId: p.tenant!.tenantId } });
      await this.audit.inTenant(tx, { tenantId: room.tenantId, action: "timetable.room_created", targetType: "room", targetId: room.id, metadata: { code: room.code, type: room.type } });
      return serialize(room);
    });
  }

  periods(p: Principal, institutionId: string) {
    return this.db.run(async (tx) => serialize(await tx.period.findMany({ where: { institutionId }, orderBy: { number: "asc" } })));
  }

  async replacePeriods(p: Principal, institutionId: string, periods: PeriodInput[]) {
    assertCan(p, "timetable.manage", { institutionId });
    const numbers = periods.map((x) => x.number);
    if (new Set(numbers).size !== numbers.length) throw new AppException("VALIDATION_FAILED", "Period numbers must be unique.");
    const sorted = [...periods].sort((a, b) => a.number - b.number);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.startTime < sorted[i - 1]!.endTime) throw new AppException("VALIDATION_FAILED", `Period ${sorted[i]!.number} starts before period ${sorted[i - 1]!.number} ends.`);
    }
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      // Routine entries point at period NUMBERS: a teaching period that still has classes can't
      // disappear or turn into a break — move those classes in the builder first.
      const teaching = new Set(sorted.filter((x) => !x.isBreak).map((x) => x.number));
      const used = await tx.timetableEntry.groupBy({ by: ["period"], where: { section: { class: { institutionId } } }, _count: { _all: true } });
      const stranded = used.filter((u) => !teaching.has(u.period));
      if (stranded.length) {
        throw new AppException(
          "CONFLICT",
          stranded.map((u) => `Period ${u.period} still has ${u._count._all} class${u._count._all === 1 ? "" : "es"} in the routine`).join("; ") + " — move or remove them in the timetable builder first.",
        );
      }
      await tx.period.deleteMany({ where: { institutionId } });
      await tx.period.createMany({ data: sorted.map((x) => ({ ...x, label: x.label ?? null, institutionId, tenantId })) });
      await this.audit.inTenant(tx, { tenantId, action: "timetable.periods_updated", targetType: "institution", targetId: institutionId, metadata: { periods: sorted.length } });
      return serialize(await tx.period.findMany({ where: { institutionId }, orderBy: { number: "asc" } }));
    });
  }

  // ── Routine ─────────────────────────────────────────────────────────────────
  private async section(tx: AppTx, sectionId: string) {
    const s = await tx.section.findUnique({ where: { id: sectionId }, include: { class: { select: { id: true, institutionId: true, name: true, nameBn: true } }, campus: { select: { id: true, name: true } } } });
    if (!s) throw new AppException("NOT_FOUND", "Section not found.");
    return s;
  }

  async sectionRoutine(p: Principal, sectionId: string, academicYearId: string) {
    return this.db.run(async (tx) => {
      const s = await this.section(tx, sectionId);
      const scope = { institutionId: s.class.institutionId, campusId: s.campusId };
      if (!can(p, "timetable.read", scope)) throw new AppException("NOT_FOUND", "Section not found.");
      const [entries, periods, subjects, teachers, rooms] = [
        await tx.timetableEntry.findMany({ where: { sectionId, academicYearId }, include: ENTRY_INCLUDE }),
        await tx.period.findMany({ where: { institutionId: s.class.institutionId }, orderBy: { number: "asc" } }),
        await tx.classSubject.findMany({ where: { classId: s.classId }, orderBy: { sortOrder: "asc" }, select: { subject: { select: { id: true, code: true, name: true, nameBn: true } } } }),
        await tx.teacherProfile.findMany({
          where: { isActive: true, employee: { status: "ACTIVE", campusId: s.campusId } },
          select: { id: true, employee: { select: { fullName: true, fullNameBn: true } } },
          orderBy: { employee: { fullName: "asc" } },
        }),
        await tx.room.findMany({ where: { campusId: s.campusId, isActive: true }, orderBy: { code: "asc" } }),
      ];
      return serialize({
        section: { id: s.id, name: s.name, class: s.class, campus: s.campus },
        periods, subjects: subjects.map((x) => x.subject), teachers, rooms, entries,
        canManage: can(p, "timetable.manage", scope),
      });
    });
  }

  /** Conflicts against everything already scheduled in that year (all sections of the tenant). */
  private async conflicts(tx: AppTx, input: TimetableEntryInput, ignoreId?: string) {
    const sameSlot = await tx.timetableEntry.findMany({
      where: { academicYearId: input.academicYearId, dayOfWeek: input.dayOfWeek, period: input.period },
      include: { section: { select: { name: true, class: { select: { name: true } } } }, subject: { select: { code: true } } },
    });
    return findTimetableConflicts({ ...input, id: ignoreId, teacherId: input.teacherId ?? null, roomId: input.roomId ?? null }, sameSlot).map((c) => ({
      kind: c.kind,
      entryId: c.entry.id,
      sectionLabel: `${c.entry.section.class.name} ${c.entry.section.name}`,
      subjectCode: c.entry.subject.code,
    }));
  }

  async check(p: Principal, input: TimetableEntryInput) {
    return this.db.run(async (tx) => {
      const s = await this.section(tx, input.sectionId);
      assertCan(p, "timetable.read", { institutionId: s.class.institutionId, campusId: s.campusId });
      const existing = await tx.timetableEntry.findFirst({ where: { academicYearId: input.academicYearId, sectionId: input.sectionId, dayOfWeek: input.dayOfWeek, period: input.period }, select: { id: true } });
      return { conflicts: (await this.conflicts(tx, input, existing?.id)) };
    });
  }

  /** Puts a subject in one cell (replacing what was there). Conflicts → 409 with details. */
  async upsert(p: Principal, input: TimetableEntryInput) {
    const tenantId = p.tenant!.tenantId;
    return this.db.run(async (tx) => {
      const s = await this.section(tx, input.sectionId);
      assertCan(p, "timetable.manage", { institutionId: s.class.institutionId, campusId: s.campusId });
      const period = await tx.period.findFirst({ where: { institutionId: s.class.institutionId, number: input.period } });
      if (!period || period.isBreak) throw new AppException("VALIDATION_FAILED", "That period isn’t a teaching period in the bell schedule.");
      const offered = await tx.classSubject.findFirst({ where: { classId: s.classId, subjectId: input.subjectId } });
      if (!offered) throw new AppException("VALIDATION_FAILED", "The subject isn’t taught in this class.");
      if (input.teacherId) {
        const t = await tx.teacherProfile.findUnique({ where: { id: input.teacherId }, include: { employee: true } });
        if (!t?.isActive || t.employee.status !== "ACTIVE") throw new AppException("VALIDATION_FAILED", "Choose an active teacher.");
      }
      if (input.roomId) {
        const room = await tx.room.findUnique({ where: { id: input.roomId } });
        if (!room?.isActive || room.campusId !== s.campusId) throw new AppException("VALIDATION_FAILED", "Choose an active room on this section’s campus.");
      }
      const existing = await tx.timetableEntry.findFirst({ where: { academicYearId: input.academicYearId, sectionId: input.sectionId, dayOfWeek: input.dayOfWeek, period: input.period } });
      const found = await this.conflicts(tx, input, existing?.id);
      if (found.length) {
        throw new AppException(
          "CONFLICT",
          "This slot double-books a teacher, room or section.",
          found.map((c) => ({ path: c.kind, message: `${c.sectionLabel} · ${c.subjectCode}` })),
        );
      }
      const data = { subjectId: input.subjectId, teacherId: input.teacherId ?? null, roomId: input.roomId ?? null };
      const row = existing
        ? await tx.timetableEntry.update({ where: { id: existing.id }, data, include: ENTRY_INCLUDE })
        : await tx.timetableEntry.create({ data: { ...input, ...data, tenantId, createdById: p.userId }, include: ENTRY_INCLUDE });
      await this.audit.inTenant(tx, { tenantId, action: "timetable.entry_saved", targetType: "section", targetId: s.id, metadata: { day: input.dayOfWeek, period: input.period, subjectId: input.subjectId } });
      return serialize(row);
    });
  }

  async remove(p: Principal, entryId: string) {
    return this.db.run(async (tx) => {
      const e = await tx.timetableEntry.findUnique({ where: { id: entryId } });
      if (!e) throw new AppException("NOT_FOUND", "Entry not found.");
      const s = await this.section(tx, e.sectionId);
      assertCan(p, "timetable.manage", { institutionId: s.class.institutionId, campusId: s.campusId });
      await tx.timetableEntry.delete({ where: { id: entryId } });
      await this.audit.inTenant(tx, { tenantId: p.tenant!.tenantId, action: "timetable.entry_removed", targetType: "section", targetId: s.id, metadata: { day: e.dayOfWeek, period: e.period } });
      return { ok: true };
    });
  }

  /** A teacher's own week (FR-046). */
  async mine(p: Principal) {
    return this.db.run(async (tx) => {
      const assignments = await myTeachingSections(tx, p.userId, toDate(todayIso()));
      const teacher = await tx.teacherProfile.findFirst({ where: { employee: { userId: p.userId } }, select: { id: true } });
      if (!teacher) return serialize({ entries: [], periods: [], teaching: assignments.length > 0 });
      const entries = await tx.timetableEntry.findMany({ where: { teacherId: teacher.id, academicYear: { isCurrent: true } }, include: ENTRY_INCLUDE });
      const institutionId = (await tx.section.findFirst({ where: { id: entries[0]?.sectionId ?? "00000000-0000-0000-0000-000000000000" }, select: { class: { select: { institutionId: true } } } }))?.class.institutionId;
      const periods = institutionId ? await tx.period.findMany({ where: { institutionId }, orderBy: { number: "asc" } }) : [];
      return serialize({ entries, periods, teaching: true });
    });
  }
}
