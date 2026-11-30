/**
 * Phase 7 — portal results & transcripts (FR-075 – FR-077), subject/period attendance (FR-047),
 * guardian absence alerts (FR-052, FR-074), server-side PDFs and async exports (FR-081 – FR-083, NFR-023).
 */
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AbsenceAlertsService } from "../src/communication/absence-alerts.service.js";
import { normalizeBdPhone } from "@shikkhadesk/shared";
import { SandboxChannels as MockMessaging } from "../src/communication/channels.js";
import { api, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let owner: string;
let admin: string;
let accountant: string;
let teacher: string;
let ctgOwner: string;
let guardian: { token: string; userId: string; phone: string; childIds: string[] };
let studentPortal: { token: string; studentId: string };

const T = "/api/v1/tenant";
const isPdf = (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-";
const binary = (res: { on: (e: string, cb: (c?: Buffer) => void) => void }, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c) => chunks.push(c!));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

async function eventually<T>(fn: () => Promise<T | null | undefined | false>, timeoutMs = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeoutMs) throw new Error("condition not met in time");
    await new Promise((r) => setTimeout(r, 250));
  }
}

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  await ensureTeacher(db, PURE_TEACHER);
  [owner, admin, accountant, teacher, ctgOwner] = (await Promise.all(
    ["principal@dhaka-ideal.test", "admin@dhaka-ideal.test", "accounts@dhaka-ideal.test", PURE_TEACHER.email, "headmaster@ctg-model.test"].map(async (e) => (await login(app, e)).accessToken),
  )) as [string, string, string, string, string];
  const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } }, include: { students: true } });
  guardian = { token: (await login(app, g.phone)).accessToken, userId: g.userId!, phone: g.phone, childIds: g.students.map((s) => s.studentId) };
  const s = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } } });
  studentPortal = { token: (await login(app, "01711000101")).accessToken, studentId: s.id };
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

// ════════════════════════════════════════════════════════════════════════════════
describe("portal results & transcripts (FR-075 – FR-077)", () => {
  let published: { id: string; studentId: string };
  let draftResultId: string;

  beforeAll(async () => {
    // A linked child with a published result, plus a DRAFT exam result for the same child.
    const pub = await db.result.findFirstOrThrow({
      where: { studentId: { in: guardian.childIds }, examClass: { resultStatus: "PUBLISHED" } },
      include: { examClass: { include: { exam: true } } },
    });
    published = { id: pub.id, studentId: pub.studentId };
    const exam = await db.exam.create({
      data: {
        tenantId: pub.tenantId, institutionId: pub.examClass.exam.institutionId, academicYearId: pub.examClass.exam.academicYearId,
        code: `P7D${Date.now() % 1_000_000}`, name: "Phase 7 draft exam", startDate: new Date("2026-11-01"), endDate: new Date("2026-11-05"),
        gradingVersionId: pub.gradingVersionId, createdById: pub.examClass.exam.createdById,
      },
    });
    const ec = await db.examClass.create({ data: { tenantId: pub.tenantId, examId: exam.id, classId: pub.examClass.classId } });
    const draft = await db.result.create({
      data: {
        tenantId: pub.tenantId, examClassId: ec.id, studentId: pub.studentId, enrollmentId: pub.enrollmentId, gradingVersionId: pub.gradingVersionId,
        totalObtained: pub.totalObtained, totalFull: pub.totalFull, percentage: pub.percentage, gpa: pub.gpa, letter: pub.letter, isPass: pub.isPass, subjects: pub.subjects as object,
      },
    });
    draftResultId = draft.id;
  });

  it("guardians see only PUBLISHED results of their linked child, with component breakdown", async () => {
    const res = await api(app).get(`${T}/portal/students/${published.studentId}/results`).set(bearer(guardian.token)).expect(200);
    const ids = res.body.results.map((r: { resultId: string }) => r.resultId);
    expect(ids).toContain(published.id);
    expect(ids).not.toContain(draftResultId);
    const r = res.body.results.find((x: { resultId: string }) => x.resultId === published.id);
    expect(r).toMatchObject({ status: "PUBLISHED", grading: { bands: expect.any(Array) } });
    expect(typeof r.gpa).toBe("number");
    const componentIds = r.subjects.flatMap((s: { components: { id: string }[] }) => s.components.map((c) => c.id));
    expect(componentIds.length).toBeGreaterThan(0);
    for (const id of componentIds) expect(res.body.componentNames[id]).toEqual(expect.any(String));
    // Every returned result is published — no matter what exists in the database.
    const statuses = await db.examClass.findMany({ where: { results: { some: { id: { in: ids } } } }, select: { resultStatus: true } });
    expect(new Set(statuses.map((s) => s.resultStatus))).toEqual(new Set(["PUBLISHED"]));
  });

  it("downloads the official transcript PDF for a published result — and audits it", async () => {
    const res = await api(app).get(`${T}/portal/students/${published.studentId}/results/${published.id}/transcript.pdf?lang=bn`).set(bearer(guardian.token)).buffer(true).parse(binary).expect(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(isPdf(res.body as Buffer)).toBe(true);
    const audit = await db.auditLog.findFirst({ where: { action: "document.generated", targetId: published.id }, orderBy: { occurredAt: "desc" } });
    expect(audit?.metadata).toMatchObject({ document: "transcript", channel: "portal" });
  });

  it("never renders an unpublished result, nor one reached through another student's path", async () => {
    await api(app).get(`${T}/portal/students/${published.studentId}/results/${draftResultId}/transcript.pdf`).set(bearer(guardian.token)).expect(404);
    const other = guardian.childIds.find((c) => c !== published.studentId) ?? studentPortal.studentId;
    await api(app).get(`${T}/portal/students/${other}/results/${published.id}/transcript.pdf`).set(bearer(guardian.token)).expect(404);
  });

  it("students can't read a child they aren't; guardians can't read unlinked students", async () => {
    if (!guardian.childIds.includes(studentPortal.studentId)) {
      await api(app).get(`${T}/portal/students/${studentPortal.studentId}/results`).set(bearer(guardian.token)).expect(404);
    }
    if (studentPortal.studentId !== published.studentId) {
      await api(app).get(`${T}/portal/students/${published.studentId}/results`).set(bearer(studentPortal.token)).expect(404);
      await api(app).get(`${T}/portal/students/${published.studentId}/results/${published.id}/transcript.pdf`).set(bearer(studentPortal.token)).expect(404);
    }
    // Staff tokens are not portal users.
    await api(app).get(`${T}/portal/students/${published.studentId}/results`).set(bearer(owner)).expect(403);
  });

  it("staff transcript PDF marks unpublished results and is scoped like the student record", async () => {
    const res = await api(app).get(`${T}/students/${published.studentId}/transcript.pdf`).set(bearer(owner)).buffer(true).parse(binary).expect(200);
    expect(isPdf(res.body as Buffer)).toBe(true);
    const audit = await db.auditLog.findFirst({ where: { action: "document.generated", targetId: published.studentId }, orderBy: { occurredAt: "desc" } });
    expect((audit?.metadata as { unpublished: number }).unpublished).toBeGreaterThanOrEqual(1);
    await api(app).get(`${T}/students/${published.studentId}/transcript.pdf`).set(bearer(ctgOwner)).expect(404);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("receipt PDFs (FR-066)", () => {
  it("staff and the linked guardian get the receipt; nobody else does", async () => {
    const mine = await db.payment.findFirstOrThrow({ where: { studentId: { in: guardian.childIds }, status: "CONFIRMED", receipt: { isNot: null } } });
    const other = await db.payment.findFirstOrThrow({ where: { tenantId: fx.a.id, studentId: { notIn: guardian.childIds }, status: "CONFIRMED", receipt: { isNot: null } } });
    const staff = await api(app).get(`${T}/finance/payments/${mine.id}/receipt.pdf`).set(bearer(accountant)).buffer(true).parse(binary).expect(200);
    expect(isPdf(staff.body as Buffer)).toBe(true);
    const portal = await api(app).get(`${T}/portal/receipts/${mine.id}/receipt.pdf?lang=bn`).set(bearer(guardian.token)).buffer(true).parse(binary).expect(200);
    expect(isPdf(portal.body as Buffer)).toBe(true);
    await api(app).get(`${T}/portal/receipts/${other.id}/receipt.pdf`).set(bearer(guardian.token)).expect(404);
    await api(app).get(`${T}/finance/payments/${mine.id}/receipt.pdf`).set(bearer(ctgOwner)).expect(404);
    await api(app).get(`${T}/finance/payments/${mine.id}/receipt.pdf`).set(bearer(teacher)).expect(403);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("subject / period attendance (FR-047)", () => {
  it("lists the day's timetable periods with what the caller may record", async () => {
    const entry = await db.timetableEntry.findFirstOrThrow({ where: { tenantId: fx.a.id }, include: { section: true } });
    // Any date with that weekday, on or before today.
    const d = new Date();
    while (d.getUTCDay() !== entry.dayOfWeek) d.setUTCDate(d.getUTCDate() - 1);
    const date = d.toISOString().slice(0, 10);
    const res = await api(app).get(`${T}/attendance/slots?sectionId=${entry.sectionId}&date=${date}`).set(bearer(owner)).expect(200);
    expect(res.body.dayOfWeek).toBe(entry.dayOfWeek);
    expect(res.body.slots.find((s: { period: number }) => s.period === entry.period)).toMatchObject({ subject: { id: entry.subjectId }, canRecord: true });
    await api(app).get(`${T}/attendance/slots?sectionId=${entry.sectionId}&date=${date}`).set(bearer(ctgOwner)).expect(404);
  });

  it("a subject teacher records a period session — separate from the daily roll call, only for their subject", async () => {
    const fx2 = await ensureTeacher(db, PURE_TEACHER);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());
    const slots = await api(app).get(`${T}/attendance/slots?sectionId=${fx2.section.id}&date=${today}`).set(bearer(teacher)).expect(200);
    const subjects = slots.body.subjects as { id: string; canRecord: boolean }[];
    expect(subjects.filter((s) => s.canRecord).map((s) => s.id)).toEqual([fx2.subject.id]);
    const other = subjects.find((s) => s.id !== fx2.subject.id)!;

    const key = { sectionId: fx2.section.id, date: today, subjectId: fx2.subject.id, period: 8 };
    const sheet = await api(app).get(`${T}/attendance/sheet?sectionId=${key.sectionId}&date=${today}&subjectId=${key.subjectId}&period=8`).set(bearer(teacher)).expect(200);
    expect(sheet.body.canRecord).toBe(true);
    const records = sheet.body.students.map((s: { id: string }, i: number) => ({ studentId: s.id, status: i === 0 ? "ABSENT" : "PRESENT" }));
    const saved = await api(app).put(`${T}/attendance/sessions`).set(bearer(teacher)).send({ ...key, submit: true, records }).expect(200);
    expect(saved.body).toMatchObject({ status: "SUBMITTED", guardiansAlerted: false });
    const session = await db.attendanceSession.findUniqueOrThrow({ where: { id: saved.body.sessionId } });
    expect(session).toMatchObject({ subjectId: fx2.subject.id, period: 8 });

    await api(app).put(`${T}/attendance/sessions`).set(bearer(teacher)).send({ ...key, subjectId: other.id, records }).expect(403);
    const after = await api(app).get(`${T}/attendance/slots?sectionId=${fx2.section.id}&date=${today}`).set(bearer(teacher)).expect(200);
    const shown = [...after.body.slots, ...after.body.extra].find((x: { period: number; session: { status: string } | null }) => x.period === 8);
    expect(shown?.session?.status).toBe("SUBMITTED");
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("guardian absence alerts (FR-052, FR-074)", () => {
  let child: { id: string; sectionId: string };
  let presentGuardianUserIds: string[];

  /** A date (≤ today, inside the academic year) with no daily roll call for the section yet. */
  async function freeDate(sectionId: string) {
    const d = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date())}T00:00:00Z`);
    for (let i = 0; i < 300; i++) {
      if (!(await db.attendanceSession.findFirst({ where: { sectionId, date: d, subjectId: null } }))) return d.toISOString().slice(0, 10);
      d.setUTCDate(d.getUTCDate() - 1);
    }
    throw new Error("no free date");
  }

  async function submitRollCall(absent: string[]) {
    const date = await freeDate(child.sectionId);
    const sheet = await api(app).get(`${T}/attendance/sheet?sectionId=${child.sectionId}&date=${date}`).set(bearer(owner)).expect(200);
    const records = sheet.body.students.map((s: { id: string }) => ({ studentId: s.id, status: absent.includes(s.id) ? "ABSENT" : "PRESENT" }));
    const res = await api(app).put(`${T}/attendance/sessions`).set(bearer(owner)).send({ sectionId: child.sectionId, date, submit: true, records }).expect(200);
    return { ...res.body, studentIds: records.map((r: { studentId: string }) => r.studentId) as string[] };
  }

  beforeAll(async () => {
    const e = await db.enrollment.findFirstOrThrow({ where: { studentId: { in: guardian.childIds }, status: "ACTIVE" } });
    child = { id: e.studentId, sectionId: e.sectionId };
  });

  it("is a tenant policy: off by default, readable by admins, changeable only by the owner (audited)", async () => {
    expect((await api(app).get(`${T}/settings`).set(bearer(admin)).expect(200)).body).toEqual({ notifyGuardianOnAbsence: false, smsAnnouncements: false, pushNotifications: true });
    await api(app).patch(`${T}/settings`).set(bearer(admin)).send({ notifyGuardianOnAbsence: true }).expect(403);
    await api(app).get(`${T}/settings`).set(bearer(teacher)).expect(403);
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({}).expect(400);
  });

  it("with the policy off, a submitted roll call alerts nobody", async () => {
    const before = await db.notification.count({ where: { kind: "attendance.absent" } });
    const r = await submitRollCall([child.id]);
    expect(r.guardiansAlerted).toBe(false);
    // Even if a job were processed, the worker re-checks the policy.
    expect(await app.get(AbsenceAlertsService).process({ tenantId: fx.a.id, sessionId: r.sessionId })).toEqual({ skipped: true });
    expect(await db.notification.count({ where: { kind: "attendance.absent" } })).toBe(before);
  });

  it("with the policy on: only the absent child's linked guardians are told — in-app, SMS and e-mail, once", async () => {
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({ notifyGuardianOnAbsence: true }).expect(200);
    expect(await db.auditLog.findFirst({ where: { action: "tenant.settings.updated", tenantId: fx.a.id } })).not.toBeNull();
    MockMessaging.sent.length = 0;

    const r = await submitRollCall([child.id]);
    expect(r.guardiansAlerted).toBe(true);
    const dedupeKey = `absence:${r.sessionId}:${child.id}`;
    const n = await eventually(() => db.notification.findFirst({ where: { tenantId: fx.a.id, userId: guardian.userId, dedupeKey } }));
    expect(n).toMatchObject({ kind: "attendance.absent", link: `/portal/attendance?child=${child.id}` });

    const links = await db.studentGuardian.findMany({ where: { studentId: child.id }, include: { guardian: true } });
    const attempts = await eventually(async () => {
      const rows = await db.deliveryAttempt.findMany({ where: { tenantId: fx.a.id, dedupeKey: { startsWith: dedupeKey } } });
      return rows.length && rows.every((x) => x.status !== "PENDING") ? rows : null;
    });
    const sms = attempts.filter((a) => a.channel === "SMS");
    expect(sms).toHaveLength(links.length);
    expect(sms.every((a) => a.status === "SENT" && a.attempts === 1 && a.provider === "sandbox-sms")).toBe(true);
    // Masked destination only — never the number or the message text.
    expect(sms.map((a) => a.recipientMasked)).toContain(`+88*****${guardian.phone.slice(-3)}`);
    expect(JSON.stringify(attempts)).not.toContain(guardian.phone);
    expect(attempts.filter((a) => a.channel === "EMAIL")).toHaveLength(links.filter((l) => l.guardian.email).length);
    expect(MockMessaging.sent.filter((m) => m.channel === "SMS").map((m) => m.to).sort()).toEqual(links.map((l) => normalizeBdPhone(l.guardian.phone)).sort());

    // Guardians of PRESENT classmates got nothing; nor did the other tenant.
    presentGuardianUserIds = (await db.guardian.findMany({
      where: { userId: { not: null }, students: { some: { studentId: { in: r.studentIds.filter((s: string) => s !== child.id) } } }, NOT: { students: { some: { studentId: child.id } } } },
      select: { userId: true },
    })).map((g) => g.userId!);
    expect(await db.notification.count({ where: { dedupeKey: { startsWith: `absence:${r.sessionId}:` }, userId: { in: presentGuardianUserIds } } })).toBe(0);
    expect(await db.notification.count({ where: { dedupeKey: { startsWith: `absence:${r.sessionId}:` }, tenantId: { not: fx.a.id } } })).toBe(0);
    // The message names only the guardian's own child.
    const otherNames = await db.student.findMany({ where: { id: { in: r.studentIds.filter((s: string) => s !== child.id) } }, select: { fullName: true } });
    for (const s of otherNames) expect(n.body).not.toContain(s.fullName);

    // FR-074: notifications are readable only by their recipient — the owner can't list them.
    const ownersView = await api(app).get(`${T}/notifications`).set(bearer(owner)).expect(200);
    expect(JSON.stringify(ownersView.body)).not.toContain(dedupeKey);
    const guardiansView = await api(app).get(`${T}/notifications`).set(bearer(guardian.token)).expect(200);
    expect(JSON.stringify(guardiansView.body)).toContain(n.title);

    // Idempotent: re-running the job (BullMQ is at-least-once) creates nothing new and re-sends nothing.
    const sentBefore = MockMessaging.sent.length;
    await app.get(AbsenceAlertsService).process({ tenantId: fx.a.id, sessionId: r.sessionId });
    expect(await db.notification.count({ where: { userId: guardian.userId, dedupeKey } })).toBe(1);
    expect(MockMessaging.sent.length).toBe(sentBefore);
    expect(await app.get(AbsenceAlertsService).enqueue({ tenantId: fx.a.id, sessionId: r.sessionId })).toBe(true); // same job id → ignored
    await new Promise((res) => setTimeout(res, 800));
    expect(await db.notification.count({ where: { userId: guardian.userId, dedupeKey } })).toBe(1);
    expect(MockMessaging.sent.length).toBe(sentBefore);
  });

  it("a failed SMS is logged as FAILED and only that one is retried", async () => {
    MockMessaging.failFor.add(normalizeBdPhone(guardian.phone)!);
    const svc = app.get(AbsenceAlertsService);
    // Submit with the worker racing us is fine: whichever run sends first, the phone fails.
    const r = await submitRollCall([child.id]);
    const key = (id: string) => ({ tenantId: fx.a.id, dedupeKey: { startsWith: `absence:${r.sessionId}:${child.id}` }, channel: "SMS" as const, recipientMasked: id });
    const masked = `+88*****${guardian.phone.slice(-3)}`;
    const failed = await eventually(() => db.deliveryAttempt.findFirst({ where: { ...key(masked), status: "FAILED" } }));
    expect(failed.lastError).toMatch(/rejected/);
    MockMessaging.failFor.delete(normalizeBdPhone(guardian.phone)!);
    const sentBefore = MockMessaging.sent.length;
    await svc.process({ tenantId: fx.a.id, sessionId: r.sessionId });
    const ok = await eventually(() => db.deliveryAttempt.findFirst({ where: { ...key(masked), status: "SENT" } }));
    expect(ok.attempts).toBeGreaterThanOrEqual(2);
    // Only the previously failed message went out again.
    expect(MockMessaging.sent.slice(sentBefore).map((m) => m.to)).toEqual([normalizeBdPhone(guardian.phone)]);
    expect(await db.notification.count({ where: { userId: guardian.userId, dedupeKey: `absence:${r.sessionId}:${child.id}` } })).toBe(1);
  });

  it("draft saves and period sessions never alert", async () => {
    const date = await freeDate(child.sectionId);
    const sheet = await api(app).get(`${T}/attendance/sheet?sectionId=${child.sectionId}&date=${date}`).set(bearer(owner)).expect(200);
    const records = sheet.body.students.map((s: { id: string }) => ({ studentId: s.id, status: "ABSENT" }));
    const draft = await api(app).put(`${T}/attendance/sessions`).set(bearer(owner)).send({ sectionId: child.sectionId, date, records }).expect(200);
    expect(draft.body.guardiansAlerted).toBe(false);
    expect(await app.get(AbsenceAlertsService).process({ tenantId: fx.a.id, sessionId: draft.body.sessionId })).toEqual({ skipped: true });
    await api(app).patch(`${T}/settings`).set(bearer(owner)).send({ notifyGuardianOnAbsence: false }).expect(200);
  });
});

// ════════════════════════════════════════════════════════════════════════════════
describe("server-side report PDFs and background exports (FR-081 – FR-083, NFR-023)", () => {
  it("streams a small report as an audited PDF", async () => {
    const res = await api(app).get(`${T}/reports/outstanding-dues/export.pdf?lang=bn`).set(bearer(accountant)).buffer(true).parse(binary).expect(200);
    expect(isPdf(res.body as Buffer)).toBe(true);
    const audit = await db.auditLog.findFirst({ where: { action: "report.exported", tenantId: fx.a.id }, orderBy: { occurredAt: "desc" } });
    expect(audit?.metadata).toMatchObject({ report: "outstanding-dues", format: "pdf" });
    await api(app).get(`${T}/reports/outstanding-dues/export.pdf`).set(bearer(teacher)).expect(403);
  });

  it("builds a large CSV in the background into private storage, with an audited, short-lived link", async () => {
    const req = await api(app).post(`${T}/exports`).set(bearer(accountant)).send({ report: "outstanding-dues", format: "csv", filters: {} }).expect(202);
    expect(req.body).toMatchObject({ status: "QUEUED", format: "csv" });
    const id = req.body.id as string;
    const done = await eventually(async () => {
      const j = (await api(app).get(`${T}/exports/${id}`).set(bearer(accountant)).expect(200)).body;
      return j.status === "READY" || j.status === "FAILED" ? j : null;
    });
    expect(done).toMatchObject({ status: "READY", fileName: expect.stringMatching(/^outstanding-dues-\d{4}-\d{2}-\d{2}\.csv$/), expired: false });
    expect(done.rowCount).toBeGreaterThan(0);

    const row = await db.exportJob.findUniqueOrThrow({ where: { id } });
    expect(row.storageKey).toBe(`tenants/${fx.a.id}/exports/${id}/${done.fileName}`);
    const exported = await db.auditLog.findFirst({ where: { action: "report.exported", targetId: id } });
    expect(exported?.metadata).toMatchObject({ report: "outstanding-dues", format: "csv", async: true, rows: done.rowCount });

    const link = await api(app).post(`${T}/exports/${id}/download`).set(bearer(accountant)).expect(200);
    expect(new Date(link.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(300_000);
    const file = await fetch(link.body.url);
    expect(file.status).toBe(200);
    const csv = await file.text();
    expect(csv.replace(/^﻿/, "").split("\n")[0]).toMatch(/^Student ID,Name/);
    expect(await db.auditLog.count({ where: { action: "report.export.downloaded", targetId: id } })).toBe(1);
    // The bucket is private: the object can't be read without the signature.
    const bare = new URL(link.body.url);
    expect((await fetch(`${bare.origin}${bare.pathname}`)).status).toBeGreaterThanOrEqual(400);
  });

  it("an export is visible only to the person who requested it", async () => {
    const mine = await api(app).post(`${T}/exports`).set(bearer(accountant)).send({ report: "daily-collection", format: "pdf", lang: "bn", filters: { from: "2026-01-01", to: "2026-12-31" } }).expect(202);
    await api(app).get(`${T}/exports/${mine.body.id}`).set(bearer(owner)).expect(404);
    await api(app).post(`${T}/exports/${mine.body.id}/download`).set(bearer(owner)).expect(404);
    expect((await api(app).get(`${T}/exports`).set(bearer(owner)).expect(200)).body.map((j: { id: string }) => j.id)).not.toContain(mine.body.id);
    await api(app).get(`${T}/exports/${mine.body.id}`).set(bearer(ctgOwner)).expect(404);
    await api(app).post(`${T}/exports`).set(bearer(teacher)).send({ report: "outstanding-dues", format: "csv", filters: {} }).expect(403);

    const done = await eventually(async () => {
      const j = (await api(app).get(`${T}/exports/${mine.body.id}`).set(bearer(accountant))).body;
      return j.status === "READY" || j.status === "FAILED" ? j : null;
    }, 45_000);
    expect(done.status).toBe("READY");
    const link = await api(app).post(`${T}/exports/${mine.body.id}/download`).set(bearer(accountant)).expect(200);
    const pdf = Buffer.from(await (await fetch(link.body.url)).arrayBuffer());
    expect(isPdf(pdf)).toBe(true);
  });

  it("business errors fail the job (no retries) and the request itself is immutable", async () => {
    const bad = await api(app).post(`${T}/exports`).set(bearer(accountant)).send({ report: "student-ledger", format: "csv", filters: {} }).expect(202);
    const done = await eventually(async () => {
      const j = (await api(app).get(`${T}/exports/${bad.body.id}`).set(bearer(accountant))).body;
      return j.status === "FAILED" || j.status === "READY" ? j : null;
    });
    expect(done).toMatchObject({ status: "FAILED", error: "Choose a student." });
    await api(app).post(`${T}/exports/${bad.body.id}/download`).set(bearer(accountant)).expect(409);
    await expect(db.exportJob.update({ where: { id: bad.body.id }, data: { filters: { studentId: null } } })).rejects.toThrow(/immutable/);
    await expect(db.exportJob.update({ where: { id: bad.body.id }, data: { status: "READY" } })).rejects.toThrow(/final/);
  });
});
