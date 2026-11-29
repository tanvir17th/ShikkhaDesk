import { test } from "node:test";
import assert from "node:assert/strict";
import { BD_GPA5_BANDS, bandRanges, createStudentSchema, gradingVersionSchema, studentImportRowSchema, STUDENT_TRANSITIONS, academicYearSchema } from "../src/index.ts";

test("BD GPA5 template is a valid grading version with derived ranges", () => {
  const v = gradingVersionSchema.parse({ bands: BD_GPA5_BANDS, effectiveFrom: "2026-01-01" });
  const r = bandRanges(v.bands);
  assert.deepEqual(r.map((b) => `${b.letter} ${b.minPercent}-${b.maxPercent}`), ["A+ 80-100", "A 70-79.99", "A- 60-69.99", "B 50-59.99", "C 40-49.99", "D 33-39.99", "F 0-32.99"]);
});

test("grading rejects gaps at zero, duplicate thresholds and inverted grade points", () => {
  assert.equal(gradingVersionSchema.safeParse({ bands: BD_GPA5_BANDS.filter((b) => b.letter !== "F"), effectiveFrom: "2026-01-01" }).success, false);
  assert.equal(gradingVersionSchema.safeParse({ bands: [...BD_GPA5_BANDS, { letter: "X", minPercent: 80, gradePoint: 1, isPass: true }], effectiveFrom: "2026-01-01" }).success, false);
  const inverted = BD_GPA5_BANDS.map((b) => (b.letter === "B" ? { ...b, gradePoint: 4.5 } : b));
  assert.equal(gradingVersionSchema.safeParse({ bands: inverted, effectiveFrom: "2026-01-01" }).success, false);
});

test("academic year end must follow start", () => {
  assert.equal(academicYearSchema.safeParse({ institutionId: crypto.randomUUID(), name: "2026", startDate: "2026-12-31", endDate: "2026-01-01" }).success, false);
});

test("import rows accept DD/MM/YYYY and +880 numbers, and normalise them", () => {
  const r = studentImportRowSchema.parse({
    full_name: "Rafi Karim", date_of_birth: "14/05/2012", gender: "male", class_code: "c8", section: "A", roll_no: "12",
    admission_date: "2026-01-05", guardian_name: "Abdul Karim", guardian_relationship: "father", guardian_phone: "+880 1712-345678", student_no: "",
  });
  assert.equal(r.date_of_birth, "2012-05-14");
  assert.equal(r.guardian_phone, "01712345678");
  assert.equal(r.class_code, "C8");
  assert.equal(r.student_no, undefined);
});

test("active students require an enrollment; lifecycle has no exit from ARCHIVED", () => {
  const base = { institutionId: crypto.randomUUID(), fullName: "A B", dateOfBirth: "2012-01-01", gender: "MALE", admissionDate: "2026-01-01", guardians: [{ guardianId: crypto.randomUUID(), relationship: "FATHER" }] };
  assert.equal(createStudentSchema.safeParse({ ...base, status: "ACTIVE" }).success, false);
  assert.equal(createStudentSchema.safeParse({ ...base, status: "APPLICANT" }).success, true);
  assert.deepEqual(STUDENT_TRANSITIONS.ARCHIVED, []);
});
