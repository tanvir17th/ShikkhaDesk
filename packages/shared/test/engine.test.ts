import { test } from "node:test";
import assert from "node:assert/strict";
import { BD_GPA5_BANDS, attendancePercent, componentsSchema, computeStudentResult, rankResults, type EngineMark, type EngineSubject } from "../src/index.ts";

const bands = BD_GPA5_BANDS.map((b) => ({ ...b, isPass: b.isPass }));
const subject = (code: string, isOptional = false): EngineSubject => ({
  examSubjectId: code, subjectId: code, code, name: code, isOptional,
  components: [
    { id: `${code}-CQ`, code: "CQ", maxMarks: 70, passMarks: 23, weight: 70 },
    { id: `${code}-MCQ`, code: "MCQ", maxMarks: 30, passMarks: 10, weight: 30 },
  ],
});
const marks = (entries: Record<string, [number | null, boolean?]>) =>
  new Map<string, EngineMark>(Object.entries(entries).map(([k, [v, abs]]) => [k, { value: abs ? null : v, isAbsent: !!abs }]));
const opts = { maxGradePoint: 5 };

test("subject grade from weighted percentage", () => {
  const r = computeStudentResult([subject("BAN")], marks({ "BAN-CQ": [60], "BAN-MCQ": [25] }), bands, opts);
  assert.equal(r.subjects[0]!.percent, 85);
  assert.equal(r.subjects[0]!.letter, "A+");
  assert.equal(r.gpa, 5);
});

test("failing a component's pass mark fails the subject even with a high total", () => {
  const r = computeStudentResult([subject("MATH")], marks({ "MATH-CQ": [68], "MATH-MCQ": [9] }), bands, opts);
  assert.equal(r.subjects[0]!.percent, 77);
  assert.equal(r.subjects[0]!.letter, "F");
  assert.equal(r.isPass, false);
  assert.equal(r.gpa, 0);
});

test("any compulsory F fails the whole result; absence in every component is an F", () => {
  const r = computeStudentResult([subject("BAN"), subject("ENG")], marks({ "BAN-CQ": [60], "BAN-MCQ": [25], "ENG-CQ": [null, true], "ENG-MCQ": [null, true] }), bands, opts);
  assert.equal(r.subjects[1]!.absent, true);
  assert.equal(r.letter, "F");
  assert.equal(r.gpa, 0);
});

test("optional subject adds only grade points above 2.00, GPA truncated and capped", () => {
  // BAN A (4.0), ENG A- (3.5), HMATH A+ (5.0 → +3.0 bonus) → (7.5 + 3) / 2 = 5.25 → capped 5.00
  const r = computeStudentResult([subject("BAN"), subject("ENG"), subject("HMATH", true)], marks({
    "BAN-CQ": [50], "BAN-MCQ": [22], "ENG-CQ": [45], "ENG-MCQ": [20], "HMATH-CQ": [60], "HMATH-MCQ": [25],
  }), bands, opts);
  assert.deepEqual(r.subjects.map((s) => s.letter), ["A", "A-", "A+"]);
  assert.equal(r.gpaWithoutOptional, 3.75);
  assert.equal(r.gpa, 5);
  // BAN B (3.0) + ENG A- (3.5) + HMATH D (1.0 → no bonus) → 3.25, letter B
  const r2 = computeStudentResult([subject("BAN"), subject("ENG"), subject("HMATH", true)], marks({
    "BAN-CQ": [40], "BAN-MCQ": [15], "ENG-CQ": [45], "ENG-MCQ": [20], "HMATH-CQ": [25], "HMATH-MCQ": [10],
  }), bands, opts);
  assert.equal(r2.gpa, 3.25);
  assert.equal(r2.letter, "B");
});

test("missing marks are counted, never silently treated as zero-passing", () => {
  const r = computeStudentResult([subject("BAN")], marks({ "BAN-CQ": [60] }), bands, opts);
  assert.equal(r.missing, 1);
});

test("competition ranking: ties share a rank, failures are unranked", () => {
  const ranked = rankResults([
    { id: "a", gpa: 5, totalObtained: 900, isPass: true },
    { id: "b", gpa: 5, totalObtained: 900, isPass: true },
    { id: "c", gpa: 4.5, totalObtained: 950, isPass: true },
    { id: "d", gpa: 0, totalObtained: 500, isPass: false },
  ]);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 1, 3, null]);
});

test("component weights must total 100%", () => {
  assert.equal(componentsSchema.safeParse([{ code: "CQ", name: "CQ", maxMarks: 70, weight: 60 }, { code: "MCQ", name: "MCQ", maxMarks: 30, weight: 30 }]).success, false);
});

test("attendance percentage: late attends, excused excluded", () => {
  assert.equal(attendancePercent({ present: 15, late: 3, absent: 2, excused: 5 }), 90);
  assert.equal(attendancePercent({ present: 0, late: 0, absent: 0, excused: 3 }), null);
});
