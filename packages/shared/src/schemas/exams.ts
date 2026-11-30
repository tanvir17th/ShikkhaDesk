import { z } from "zod";
import { codeSchema, isoDate, optionalText, trimmed } from "./common.ts";

/** FR-058 result workflow. */
export const RESULT_STATUS = ["DRAFT", "REVIEWED", "APPROVED", "PUBLISHED"] as const;
export type ResultStatus = (typeof RESULT_STATUS)[number];
/** Allowed transitions; PUBLISHED is terminal (changes go through revisions, FR-059). */
export const RESULT_TRANSITIONS: Record<ResultStatus, readonly ResultStatus[]> = {
  DRAFT: ["REVIEWED"],
  REVIEWED: ["APPROVED", "DRAFT"],
  APPROVED: ["PUBLISHED", "DRAFT"],
  PUBLISHED: [],
};

const decimal2 = z.number().min(0).max(1000).multipleOf(0.01);

export const componentSchema = z
  .object({
    code: codeSchema,
    name: trimmed(60),
    maxMarks: decimal2.positive(),
    passMarks: decimal2.nullable().optional(),
    /** Share of the subject percentage, in percent. All components of a subject sum to 100. */
    weight: z.number().positive().max(100).multipleOf(0.01),
  })
  .refine((c) => c.passMarks == null || c.passMarks <= c.maxMarks, { path: ["passMarks"], message: "Pass marks exceed max marks" });

export const componentsSchema = z
  .array(componentSchema)
  .min(1)
  .max(6)
  .refine((cs) => new Set(cs.map((c) => c.code)).size === cs.length, "Component codes must be unique")
  .refine((cs) => Math.abs(cs.reduce((s, c) => s + c.weight, 0) - 100) < 0.001, "Component weights must add up to 100%");

/** FR-053/054 */
export const createExamSchema = z
  .object({
    institutionId: z.uuid(),
    academicYearId: z.uuid(),
    termId: z.uuid().nullable().optional(),
    code: codeSchema,
    name: trimmed(120),
    nameBn: optionalText(120),
    startDate: isoDate,
    endDate: isoDate,
    /** The scale's CURRENTLY PUBLISHED version is pinned to the exam (BR-005). */
    gradingScaleId: z.uuid(),
    classIds: z.array(z.uuid()).min(1).max(40),
    /** Applied to every subject of every selected class; editable per subject afterwards. */
    components: componentsSchema,
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "End date is before the start date" });
export type CreateExamInput = z.infer<typeof createExamSchema>;

export const markEntrySchema = z.object({
  sectionId: z.uuid(),
  subjectId: z.uuid(),
  entries: z
    .array(
      z
        .object({ studentId: z.uuid(), componentId: z.uuid(), value: decimal2.nullable(), isAbsent: z.boolean().default(false) })
        .refine((e) => !(e.isAbsent && e.value != null), { message: "An absent student can’t have marks" }),
    )
    .min(1)
    .max(2000),
});

export const resultTransitionSchema = z.object({
  to: z.enum(RESULT_STATUS),
  reason: z.string().trim().min(5).max(500).optional(),
});

/** FR-059: post-publication change with reason and full audit trail. */
export const resultRevisionSchema = z.object({
  studentId: z.uuid(),
  reason: z.string().trim().min(10).max(1000),
  marks: z
    .array(z.object({ componentId: z.uuid(), value: decimal2.nullable(), isAbsent: z.boolean().default(false) }).refine((e) => !(e.isAbsent && e.value != null)))
    .min(1)
    .max(60),
});

// ── Result engine (pure, deterministic, shared by API, UI and printouts) ───────────

export interface EngineBand {
  letter: string;
  minPercent: number;
  gradePoint: number;
  isPass: boolean;
}
export interface EngineComponent {
  id: string;
  code: string;
  maxMarks: number;
  passMarks: number | null;
  weight: number;
}
export interface EngineSubject {
  examSubjectId: string;
  subjectId: string;
  code: string;
  name: string;
  isOptional: boolean;
  components: EngineComponent[];
}
export interface EngineMark {
  value: number | null;
  isAbsent: boolean;
}
export interface SubjectOutcome {
  examSubjectId: string;
  subjectId: string;
  code: string;
  name: string;
  isOptional: boolean;
  components: { id: string; code: string; maxMarks: number; value: number | null; isAbsent: boolean; failed: boolean }[];
  obtained: number;
  full: number;
  percent: number;
  letter: string;
  gradePoint: number;
  isPass: boolean;
  absent: boolean;
  missing: number;
}
export interface StudentOutcome {
  subjects: SubjectOutcome[];
  totalObtained: number;
  totalFull: number;
  percentage: number;
  gpa: number;
  gpaWithoutOptional: number;
  letter: string;
  isPass: boolean;
  missing: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** Bangladesh boards report GPA truncated (not rounded) to two decimals. */
const trunc2 = (n: number) => Math.floor(n * 100 + 1e-9) / 100;

export interface EngineOptions {
  maxGradePoint: number;
  /** BD rule: only grade points ABOVE this from the optional (4th) subject add to the GPA. */
  optionalBonusThreshold?: number;
}

/**
 * BD-style result for one student (versioned bands passed in by the caller):
 *  • subject % = Σ(component obtained / max × weight) — absent counts as 0
 *  • failing any component's pass mark, or being absent for the whole subject, is an F
 *  • any compulsory F ⇒ overall F with GPA 0.00
 *  • optional subject adds max(0, GP − threshold) to the compulsory GP sum
 *  • GPA = min(max, sum ÷ number of compulsory subjects), truncated to 2 decimals
 */
export function computeStudentResult(subjects: EngineSubject[], marks: Map<string, EngineMark>, bands: EngineBand[], opts: EngineOptions): StudentOutcome {
  const sorted = [...bands].sort((a, b) => b.minPercent - a.minPercent);
  const failBand = [...sorted].reverse().find((b) => !b.isPass) ?? sorted.at(-1)!;
  const bandFor = (pct: number) => sorted.find((b) => pct >= b.minPercent) ?? failBand;

  const outcomes: SubjectOutcome[] = subjects.map((s) => {
    let weighted = 0;
    let weights = 0;
    let obtained = 0;
    let full = 0;
    let missing = 0;
    let componentFail = false;
    const comps = s.components.map((c) => {
      const m = marks.get(c.id);
      const value = m?.isAbsent ? null : (m?.value ?? null);
      if (!m) missing++;
      const got = value ?? 0;
      const failed = !!m && c.passMarks != null && (m.isAbsent || got < c.passMarks);
      componentFail ||= failed;
      weighted += (got / c.maxMarks) * c.weight;
      weights += c.weight;
      obtained += got;
      full += c.maxMarks;
      return { id: c.id, code: c.code, maxMarks: c.maxMarks, value, isAbsent: !!m?.isAbsent, failed };
    });
    const percent = r2(weights ? (weighted / weights) * 100 : 0);
    const absent = comps.length > 0 && comps.every((c) => c.isAbsent);
    const band = absent || componentFail ? failBand : bandFor(percent);
    return {
      examSubjectId: s.examSubjectId, subjectId: s.subjectId, code: s.code, name: s.name, isOptional: s.isOptional,
      components: comps, obtained: r2(obtained), full: r2(full), percent,
      letter: band.letter, gradePoint: band.gradePoint, isPass: band.isPass, absent, missing,
    };
  });

  const compulsory = outcomes.filter((o) => !o.isOptional);
  const optional = outcomes.filter((o) => o.isOptional);
  const missing = outcomes.reduce((n, o) => n + o.missing, 0);
  const totalObtained = r2(outcomes.reduce((n, o) => n + o.obtained, 0));
  const totalFull = r2(outcomes.reduce((n, o) => n + o.full, 0));
  const isPass = compulsory.length > 0 && compulsory.every((o) => o.isPass);
  const base = compulsory.reduce((n, o) => n + o.gradePoint, 0);
  const bonus = optional.reduce((n, o) => n + Math.max(0, o.gradePoint - (opts.optionalBonusThreshold ?? 2)), 0);
  const gpa = isPass ? trunc2(Math.min(opts.maxGradePoint, (base + bonus) / compulsory.length)) : 0;
  const gpaWithoutOptional = isPass ? trunc2(Math.min(opts.maxGradePoint, base / compulsory.length)) : 0;
  const passing = sorted.filter((b) => b.isPass).sort((a, b) => b.gradePoint - a.gradePoint);
  const letter = isPass ? (passing.find((b) => b.gradePoint <= gpa + 1e-9)?.letter ?? failBand.letter) : failBand.letter;

  return {
    subjects: outcomes,
    totalObtained,
    totalFull,
    percentage: r2(totalFull ? (totalObtained / totalFull) * 100 : 0),
    gpa,
    gpaWithoutOptional,
    letter,
    isPass,
    missing,
  };
}

/** Competition ranking (1, 2, 2, 4): passed students by GPA then total; failed students unranked. */
export function rankResults<T extends { gpa: number; totalObtained: number; isPass: boolean }>(rows: T[]): (T & { rank: number | null })[] {
  const passed = rows.filter((r) => r.isPass).sort((a, b) => b.gpa - a.gpa || b.totalObtained - a.totalObtained);
  const rankOf = new Map<T, number>();
  passed.forEach((r, i) => {
    const prev = passed[i - 1];
    rankOf.set(r, prev && prev.gpa === r.gpa && prev.totalObtained === r.totalObtained ? rankOf.get(prev)! : i + 1);
  });
  return rows.map((r) => ({ ...r, rank: rankOf.get(r) ?? null }));
}
