import { createHash } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { parse } from "csv-parse/sync";
import {
  STUDENT_IMPORT_COLUMNS,
  studentImportRowSchema,
  type ImportIssue,
  type ImportPreview,
  type StudentImportColumn,
  type StudentImportRow,
} from "@shikkhadesk/shared";
import { AuditService } from "../audit/audit.service.js";
import type { Principal } from "../authz/principal.js";
import { assertCan } from "../authz/scope.js";
import { AppException } from "../common/app-exception.js";
import { formatStudentNo, nextNumber } from "../common/counters.js";
import { toDate } from "../common/dates.js";
import { TenantDb } from "../database/tenant-db.service.js";

const MAX_ROWS = 5000;
const MAX_ISSUES = 500;
const JOB_TTL_MS = 30 * 60_000;

interface ResolvedRow extends StudentImportRow {
  row: number;
  classId: string;
  sectionId: string;
}

/**
 * FR-032 bulk import: preview validates EVERY row (format, references, uniqueness in the
 * file and in the database) and stores the normalised rows; commit is all-or-nothing and
 * only possible when the preview had zero issues — no partial silent corruption.
 */
@Injectable()
export class StudentImportService {
  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
  ) {}

  template(): string {
    const header = STUDENT_IMPORT_COLUMNS.map((c) => c.key).join(",");
    const example = STUDENT_IMPORT_COLUMNS.map((c) => (c.example.includes(",") ? `"${c.example}"` : c.example)).join(",");
    return `﻿${header}\n${example}\n`;
  }

  async preview(p: Principal, input: { academicYearId: string; csv: string; fileName?: string }): Promise<ImportPreview> {
    let records: Record<string, string>[];
    try {
      records = parse(input.csv, { columns: (h: string[]) => h.map((c) => c.trim().toLowerCase()), bom: true, skip_empty_lines: true, trim: true, relax_column_count: true });
    } catch {
      throw new AppException("VALIDATION_FAILED", "The file isn’t valid CSV. Save it as “CSV UTF-8” and try again.");
    }
    if (records.length === 0) throw new AppException("VALIDATION_FAILED", "The file has no data rows.");
    if (records.length > MAX_ROWS) throw new AppException("VALIDATION_FAILED", `Import at most ${MAX_ROWS} rows at a time.`);
    const headers = Object.keys(records[0]!);
    const missing = STUDENT_IMPORT_COLUMNS.filter((c) => c.required && !headers.includes(c.key)).map((c) => c.key);
    if (missing.length) throw new AppException("VALIDATION_FAILED", `Missing required columns: ${missing.join(", ")}. Download the template for the exact headers.`);

    return this.db.run(async (tx) => {
      const year = await tx.academicYear.findUnique({ where: { id: input.academicYearId } });
      if (!year) throw new AppException("NOT_FOUND", "Academic year not found.");
      assertCan(p, "student.manage", { institutionId: year.institutionId });

      const classes = await tx.schoolClass.findMany({ where: { institutionId: year.institutionId, isActive: true }, include: { sections: { where: { isActive: true } } } });
      const classByCode = new Map(classes.map((c) => [c.code.toUpperCase(), c]));
      const issues: ImportIssue[] = [];
      const add = (row: number, column: ImportIssue["column"], message: string) => issues.length < MAX_ISSUES && issues.push({ row, column, message });

      // 1) Per-row format + reference checks.
      const parsed: (ResolvedRow | null)[] = records.map((rec, i) => {
        const row = i + 2; // header is row 1, like the spreadsheet the user sees
        const r = studentImportRowSchema.safeParse(rec);
        if (!r.success) {
          for (const issue of r.error.issues) add(row, (issue.path[0] as StudentImportColumn) ?? "row", issue.message);
          return null;
        }
        const klass = classByCode.get(r.data.class_code);
        if (!klass) return add(row, "class_code", `No active class with code ${r.data.class_code}`), null;
        const section = klass.sections.find((s) => s.name.toLowerCase() === r.data.section.toLowerCase());
        if (!section) return add(row, "section", `Class ${klass.code} has no active section “${r.data.section}”`), null;
        if (r.data.date_of_birth >= r.data.admission_date) return add(row, "date_of_birth", "Date of birth must be before the admission date"), null;
        return { ...r.data, row, classId: klass.id, sectionId: section.id };
      });

      // 2) Uniqueness inside the file and against the database.
      const valid = parsed.filter((r): r is ResolvedRow => !!r);
      const seenNo = new Map<string, number>();
      const seenRoll = new Map<string, number>();
      const guardianNames = new Map<string, { name: string; row: number }>();
      for (const r of valid) {
        if (r.student_no) {
          const prev = seenNo.get(r.student_no);
          if (prev) add(r.row, "student_no", `Duplicate of row ${prev}`);
          else seenNo.set(r.student_no, r.row);
        }
        if (r.roll_no) {
          const key = `${r.sectionId}:${r.roll_no}`;
          const prev = seenRoll.get(key);
          if (prev) add(r.row, "roll_no", `Roll ${r.roll_no} is also used in row ${prev} for the same section`);
          else seenRoll.set(key, r.row);
        }
        const g = guardianNames.get(r.guardian_phone);
        if (g && g.name.toLowerCase() !== r.guardian_name.toLowerCase()) add(r.row, "guardian_name", `Phone ${r.guardian_phone} belongs to “${g.name}” in row ${g.row}`);
        else if (!g) guardianNames.set(r.guardian_phone, { name: r.guardian_name, row: r.row });
      }
      const nos = [...seenNo.keys()];
      if (nos.length) {
        for (const s of await tx.student.findMany({ where: { studentNo: { in: nos } }, select: { studentNo: true } })) add(seenNo.get(s.studentNo)!, "student_no", `${s.studentNo} already exists`);
      }
      const rollSections = [...new Set(valid.filter((r) => r.roll_no).map((r) => r.sectionId))];
      if (rollSections.length) {
        const taken = await tx.enrollment.findMany({ where: { academicYearId: year.id, sectionId: { in: rollSections }, status: "ACTIVE", rollNo: { not: null } }, select: { sectionId: true, rollNo: true } });
        for (const t of taken) {
          const row = seenRoll.get(`${t.sectionId}:${t.rollNo}`);
          if (row) add(row, "roll_no", `Roll ${t.rollNo} is already taken in this section`);
        }
      }
      const existingGuardians = await tx.guardian.findMany({ where: { phone: { in: [...guardianNames.keys()] } }, select: { phone: true, fullName: true } });
      for (const g of existingGuardians) {
        const inFile = guardianNames.get(g.phone)!;
        if (inFile.name.toLowerCase() !== g.fullName.toLowerCase()) {
          add(inFile.row, "guardian_name", `Phone ${g.phone} is already registered to “${g.fullName}” — use that name to link siblings`);
        }
      }

      const badRows = new Set(issues.map((i) => i.row));
      for (let i = 0; i < parsed.length; i++) if (!parsed[i]) badRows.add(i + 2);
      const canCommit = issues.length === 0 && badRows.size === 0;
      const checksum = createHash("sha256").update(input.csv).digest("hex");
      const job = await tx.importJob.create({
        data: {
          tenantId: p.tenant!.tenantId,
          kind: "students",
          academicYearId: year.id,
          fileName: input.fileName,
          checksum,
          totalRows: records.length,
          validRows: records.length - badRows.size,
          rows: canCommit ? (valid as unknown as object[]) : undefined,
          issues: issues as unknown as object[],
          createdById: p.userId,
        },
      });
      return {
        jobId: job.id,
        totalRows: records.length,
        validRows: records.length - badRows.size,
        invalidRows: badRows.size,
        issues,
        guardians: { existing: existingGuardians.length, new: guardianNames.size - existingGuardians.length },
        sample: records.slice(0, 50).map((rec, i) => ({ ...(parsed[i] ?? rec), row: i + 2, valid: !badRows.has(i + 2) })) as ImportPreview["sample"],
        canCommit,
      };
    });
  }

  async commit(p: Principal, jobId: string) {
    return this.db.run(async (tx) => {
      const job = await tx.importJob.findUnique({ where: { id: jobId } });
      if (!job || job.createdById !== p.userId) throw new AppException("NOT_FOUND", "Import not found.");
      if (job.status !== "PREVIEWED") throw new AppException("CONFLICT", "This import was already committed.");
      if (Date.now() - job.createdAt.getTime() > JOB_TTL_MS) throw new AppException("CONFLICT", "This preview expired. Upload the file again.");
      if (!job.rows || (job.issues as unknown[]).length) throw new AppException("CONFLICT", "Fix every issue and preview again before importing.");
      const year = await tx.academicYear.findUniqueOrThrow({ where: { id: job.academicYearId } });
      assertCan(p, "student.manage", { institutionId: year.institutionId });

      // Claim the job first so a double-click can't import twice.
      const claimed = await tx.importJob.updateMany({ where: { id: jobId, status: "PREVIEWED" }, data: { status: "COMMITTED", committedAt: new Date() } });
      if (claimed.count !== 1) throw new AppException("CONFLICT", "This import was already committed.");

      const tenantId = job.tenantId;
      const rows = job.rows as unknown as ResolvedRow[];
      const guardianIds = new Map<string, string>();
      let createdGuardians = 0;
      for (const r of rows) {
        let guardianId = guardianIds.get(r.guardian_phone);
        if (!guardianId) {
          const existing = await tx.guardian.findUnique({ where: { tenantId_phone: { tenantId, phone: r.guardian_phone } }, select: { id: true } });
          guardianId = existing?.id ?? (await tx.guardian.create({ data: { tenantId, fullName: r.guardian_name, phone: r.guardian_phone }, select: { id: true } })).id;
          if (!existing) createdGuardians++;
          guardianIds.set(r.guardian_phone, guardianId);
        }
        const admission = toDate(r.admission_date);
        const studentNo = r.student_no ?? formatStudentNo(admission.getUTCFullYear(), await nextNumber(tx, `student:${admission.getUTCFullYear()}`));
        const student = await tx.student.create({
          data: {
            tenantId,
            institutionId: year.institutionId,
            studentNo,
            fullName: r.full_name,
            fullNameBn: r.full_name_bn ?? null,
            dateOfBirth: toDate(r.date_of_birth),
            gender: r.gender,
            bloodGroup: r.blood_group ?? null,
            presentAddress: r.present_address ?? null,
            status: "ACTIVE",
            admissionDate: admission,
            createdById: p.userId,
          },
          select: { id: true },
        });
        await tx.studentStatusHistory.create({ data: { tenantId, studentId: student.id, toStatus: "ACTIVE", reason: `Bulk import ${job.fileName ?? job.id}`, effectiveDate: admission, changedById: p.userId } });
        await tx.studentGuardian.create({ data: { tenantId, studentId: student.id, guardianId, relationship: r.guardian_relationship, isPrimary: true } });
        await tx.enrollment.create({
          data: { tenantId, studentId: student.id, academicYearId: year.id, classId: r.classId, sectionId: r.sectionId, rollNo: r.roll_no ?? null, enrolledOn: admission, createdById: p.userId },
        });
      }
      await this.audit.inTenant(tx, {
        tenantId,
        action: "students.imported",
        targetType: "import_job",
        targetId: jobId,
        metadata: { rows: rows.length, newGuardians: createdGuardians, checksum: job.checksum, fileName: job.fileName },
      });
      return { imported: rows.length, guardiansCreated: createdGuardians, guardiansLinked: guardianIds.size - createdGuardians };
    }, p, { timeoutMs: 120_000 }); // one transaction for the whole file
  }
}
