import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMISSION_TRANSITIONS, admissionTransitionSchema, findTimetableConflicts, onlineApplicationSchema, periodRowSchema, TENANT_ROLE_PERMISSIONS } from "../src/index.ts";

const e = (id: string, sectionId: string, day: number, period: number, teacherId: string | null, roomId: string | null) => ({ id, sectionId, dayOfWeek: day, period, teacherId, roomId });

test("timetable conflicts: section, teacher and room per day+period; the edited cell is ignored", () => {
  const existing = [e("1", "S1", 0, 1, "T1", "R1"), e("2", "S2", 0, 2, "T2", "R2")];
  assert.deepEqual(findTimetableConflicts({ sectionId: "S3", dayOfWeek: 0, period: 1, teacherId: "T1", roomId: "R1" }, existing).map((c) => c.kind), ["TEACHER_BUSY", "ROOM_BUSY"]);
  assert.deepEqual(findTimetableConflicts({ sectionId: "S1", dayOfWeek: 0, period: 1, teacherId: null, roomId: null }, existing).map((c) => c.kind), ["SECTION_BUSY"]);
  assert.equal(findTimetableConflicts({ id: "1", sectionId: "S1", dayOfWeek: 0, period: 1, teacherId: "T1", roomId: "R1" }, existing).length, 0);
  assert.equal(findTimetableConflicts({ sectionId: "S3", dayOfWeek: 1, period: 1, teacherId: "T1", roomId: "R1" }, existing).length, 0);
});

test("admission workflow: ENROLLED only via conversion, terminal states are closed", () => {
  for (const [from, tos] of Object.entries(ADMISSION_TRANSITIONS)) {
    if (from !== "ACCEPTED") assert.ok(!tos.includes("ENROLLED"), `${from} must not reach ENROLLED directly`);
  }
  assert.deepEqual(ADMISSION_TRANSITIONS.ENROLLED, []);
  assert.deepEqual(ADMISSION_TRANSITIONS.REJECTED, []);
  assert.equal(admissionTransitionSchema.safeParse({ to: "ENROLLED", note: "skip" }).success, false);
});

test("online application rejects bots and bad phone numbers", () => {
  const base = {
    academicYearId: "01a2291e-f81e-70c6-bd6e-0df808d2be93", classId: "01a2291e-f82f-7385-bb70-c726aa20e143", fullName: "A B", dateOfBirth: "2019-01-01",
    gender: "MALE", guardianName: "C D", guardianPhone: "01712345678", guardianRelationship: "FATHER", institutionCode: "dic", idempotencyKey: "01a2291e-f82f-7385-bb70-c726aa20e144",
  };
  assert.equal(onlineApplicationSchema.safeParse(base).success, true);
  assert.equal(onlineApplicationSchema.safeParse({ ...base, website: "x" }).success, false);
  assert.equal(onlineApplicationSchema.safeParse({ ...base, guardianPhone: "12345" }).success, false);
});

test("bell periods must end after they start; portal roles hold only portal permissions", () => {
  assert.equal(periodRowSchema.safeParse({ number: 1, startTime: "09:00", endTime: "08:45" }).success, false);
  assert.deepEqual([...TENANT_ROLE_PERMISSIONS.GUARDIAN], ["portal.guardian"]);
  assert.deepEqual([...TENANT_ROLE_PERMISSIONS.STUDENT], ["portal.self"]);
});
