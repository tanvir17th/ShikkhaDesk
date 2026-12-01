/**
 * SRS v1.1.0 §14.2 — the twelve mandatory acceptance & security scenarios, one test each.
 * Each scenario builds its own fixtures where it mutates data, so it is independent of test order.
 */
import { createHmac, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { BD_GPA5_BANDS } from "@shikkhadesk/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayIso } from "../src/common/dates.js";
import { api, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let ownerA: string;
let ownerB: string;
let accountant: string;
let teacher: Awaited<ReturnType<typeof ensureTeacher>>;
let teacherToken: string;
const T = "/api/v1/tenant";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  teacher = await ensureTeacher(db, PURE_TEACHER);
  [ownerA, ownerB, accountant, teacherToken] = (await Promise.all(
    ["principal@dhaka-ideal.test", "headmaster@ctg-model.test", "accounts@dhaka-ideal.test", PURE_TEACHER.email].map(async (e) => (await login(app, e)).accessToken),
  )) as [string, string, string, string];
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("SRS §14.2 mandatory acceptance scenarios", () => {
  it("AC-01 · cross-tenant IDOR: another tenant's records are invisible by id and in lists", async () => {
    const [student, invoice, payment, application, membership] = await Promise.all([
      db.student.findFirstOrThrow({ where: { tenantId: fx.a.id } }),
      db.invoice.findFirstOrThrow({ where: { tenantId: fx.a.id } }),
      db.payment.findFirstOrThrow({ where: { tenantId: fx.a.id } }),
      db.admissionApplication.findFirstOrThrow({ where: { tenantId: fx.a.id } }),
      db.membership.findFirstOrThrow({ where: { tenantId: fx.a.id } }),
    ]);
    for (const path of [
      `/students/${student.id}`, `/finance/invoices/${invoice.id}`, `/finance/payments/${payment.id}`, `/admissions/${application.id}`,
      `/members/${membership.id}`, `/finance/students/${student.id}/account`, `/reports/student-ledger?studentId=${student.id}`,
    ]) {
      const res = await api(app).get(`${T}${path}`).set(bearer(ownerB));
      expect([403, 404], path).toContain(res.status);
      expect(JSON.stringify(res.body)).not.toContain(student.fullName);
    }
    // Student numbers are per tenant (B may have its own STU-…); what matters is that A's record never appears.
    const list = await api(app).get(`${T}/students?q=${encodeURIComponent(student.studentNo)}&pageSize=100`).set(bearer(ownerB)).expect(200);
    expect(list.body.items.map((i: { id: string }) => i.id)).not.toContain(student.id);
    // Writes against foreign ids fail the same way.
    await api(app).patch(`${T}/students/${student.id}`).set(bearer(ownerB)).send({ fullName: "Hijacked" }).expect(404);
    expect((await db.student.findUniqueOrThrow({ where: { id: student.id } })).fullName).toBe(student.fullName);
  });

  it("AC-02 · tenant-switching attacks: forged claims, headers and switches without membership are blocked", async () => {
    const real = await login(app, "principal@dhaka-ideal.test");
    // A client-supplied tenant id is ignored.
    const members = await api(app).get(`${T}/members`).set(bearer(real.accessToken)).set("x-tenant-id", fx.b.id).query({ tenantId: fx.b.id }).expect(200);
    const tenantIds = new Set((await db.membership.findMany({ where: { id: { in: members.body.items?.map((m: { id: string }) => m.id) ?? members.body.map((m: { id: string }) => m.id) } } })).map((m) => m.tenantId));
    expect([...tenantIds]).toEqual([fx.a.id]);
    // Switching into a tenant without a membership is refused.
    await api(app).post("/api/v1/auth/switch-tenant").set(bearer(real.accessToken)).send({ tenantId: fx.b.id }).expect(403);
    // A token re-signed with someone else's tenant id is rejected (signature / membership check).
    const [h, p] = real.accessToken.split(".");
    const claims = JSON.parse(Buffer.from(p!, "base64url").toString());
    const forged = [h, Buffer.from(JSON.stringify({ ...claims, tid: fx.b.id, tenantId: fx.b.id })).toString("base64url"), real.accessToken.split(".")[2]].join(".");
    await api(app).get(`${T}/members`).set(bearer(forged)).expect(401);
    // A legitimate multi-tenant user who switches gets the new tenant only.
    const rahima = await login(app, "rahima.akter@example.test", { tenantSlug: "dhaka-ideal" });
    const sw = await api(app).post("/api/v1/auth/switch-tenant").set(bearer(rahima.accessToken)).send({ tenantId: fx.b.id }).expect(200);
    const studentA = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id } });
    await api(app).get(`${T}/students/${studentA.id}`).set(bearer(sw.body.accessToken)).expect(404);
  });

  it("AC-03 · teacher scope: attendance only for assigned sections", async () => {
    const date = todayIso();
    const sheet = await api(app).get(`${T}/attendance/sheet?sectionId=${teacher.section.id}&date=${date}`).set(bearer(teacherToken)).expect(200);
    expect(sheet.body.canRecord ?? sheet.body.canEdit ?? true).toBeTruthy();
    const mine = (await db.teacherAssignment.findMany({ where: { teacherId: teacher.teacher.id } })).map((a) => a.sectionId);
    const other = await db.section.findFirstOrThrow({ where: { campusId: teacher.section.campusId, id: { notIn: mine }, enrollments: { some: { status: "ACTIVE" } } } });
    const roster = await api(app).get(`${T}/attendance/sheet?sectionId=${other.id}&date=${date}`).set(bearer(ownerA)).expect(200);
    const res = await api(app)
      .put(`${T}/attendance/sessions`)
      .set(bearer(teacherToken))
      .send({ sectionId: other.id, date, records: roster.body.students.map((s: { id: string }) => ({ studentId: s.id, status: "PRESENT" })) });
    expect(res.status).toBe(403);
    expect(await db.attendanceSession.count({ where: { sectionId: other.id, date: new Date(`${date}T00:00:00Z`), takenById: teacher.user.id } })).toBe(0);
  });

  it("AC-04 · teacher scope: marks only for the assigned section AND subject", async () => {
    const ec = await db.examClass.findFirstOrThrow({ where: { class: { code: PURE_TEACHER.classCode, institutionId: fx.dic.id } } });
    const other = await db.classSubject.findFirstOrThrow({ where: { classId: ec.classId, subjectId: { not: teacher.subject.id } } });
    // Another subject's sheet isn't even readable (assignment-bound); read it as the owner to attempt the write.
    await api(app).get(`${T}/exam-classes/${ec.id}/marks?sectionId=${teacher.section.id}&subjectId=${other.subjectId}`).set(bearer(teacherToken)).expect(404);
    const sheet = await api(app).get(`${T}/exam-classes/${ec.id}/marks?sectionId=${teacher.section.id}&subjectId=${other.subjectId}`).set(bearer((await login(app, "principal@dhaka-ideal.test")).accessToken)).expect(200);
    const studentId = sheet.body.students[0].id;
    await api(app)
      .put(`${T}/exam-classes/${ec.id}/marks`)
      .set(bearer(teacherToken))
      .send({ sectionId: teacher.section.id, subjectId: other.subjectId, entries: [{ studentId, componentId: sheet.body.components[0].id, value: 10 }] })
      .expect((r) => expect([403, 409]).toContain(r.status));
  });

  it("AC-05 · guardian linked-student isolation", async () => {
    const g = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.a.id, userId: { not: null } }, include: { students: true } });
    const token = (await login(app, g.phone)).accessToken;
    const mine = new Set(g.students.map((s) => s.studentId));
    const stranger = await db.student.findFirstOrThrow({ where: { tenantId: fx.a.id, id: { notIn: [...mine] }, payments: { some: { status: "CONFIRMED" } } }, include: { payments: true } });
    for (const part of ["overview", "results", "fees", "attendance", "timetable"]) {
      await api(app).get(`${T}/portal/students/${stranger.id}/${part}`).set(bearer(token)).expect(404);
    }
    await api(app).get(`${T}/portal/receipts/${stranger.payments[0]!.id}`).set(bearer(token)).expect(404);
    // Staff APIs are closed to guardians altogether.
    await api(app).get(`${T}/students/${stranger.id}`).set(bearer(token)).expect(403);
    await api(app).get(`${T}/finance/payments/${stranger.payments[0]!.id}`).set(bearer(token)).expect(403);
    // Another tenant's guardian can't reach this tenant's children either.
    // Phase 8 may have linked a guardian to a staff login that signs in differently: take one that uses its own phone.
    const phones = (await db.user.findMany({ where: { phone: { not: null } }, select: { phone: true } })).map((u) => u.phone!);
    const gB = await db.guardian.findFirstOrThrow({ where: { tenantId: fx.b.id, userId: { not: null }, phone: { in: phones } } });
    const tokenB = (await login(app, gB.phone)).accessToken;
    await api(app).get(`${T}/portal/students/${[...mine][0]}/overview`).set(bearer(tokenB)).expect(404);
  });

  it("AC-06 · promotion preserves enrollment history", async () => {
    const y2026 = await db.academicYear.findFirstOrThrow({ where: { institutionId: fx.dic.id, name: "2026" } });
    const y2027 =
      (await db.academicYear.findFirst({ where: { institutionId: fx.dic.id, name: "2027" } })) ??
      (await db.academicYear.create({ data: { tenantId: fx.a.id, institutionId: fx.dic.id, name: "2027", startDate: new Date("2027-01-01"), endDate: new Date("2027-12-31") } }));
    const [c7, c8] = await Promise.all(["C7", "C8"].map((code) => db.schoolClass.findFirstOrThrow({ where: { institutionId: fx.dic.id, code }, include: { sections: true } })));
    const created = await api(app)
      .post(`${T}/students`)
      .set(bearer(ownerA))
      .send({
        institutionId: fx.dic.id, fullName: "Promotion Test", dateOfBirth: "2013-02-02", gender: "MALE", admissionDate: "2026-01-05",
        guardians: [{ guardian: { fullName: "Promo Guardian", phone: `0175${String(Date.now()).slice(-7)}` }, relationship: "FATHER", isPrimary: true }],
        enrollment: { academicYearId: y2026.id, classId: c7!.id, sectionId: c7!.sections[0]!.id },
      })
      .expect(201);
    const first = await db.enrollment.findFirstOrThrow({ where: { studentId: created.body.id } });
    await api(app)
      .post(`${T}/students/promote`)
      .set(bearer(ownerA))
      .send({ fromAcademicYearId: y2026.id, toAcademicYearId: y2027.id, items: [{ studentId: created.body.id, outcome: "PROMOTED", toClassId: c8!.id, toSectionId: c8!.sections[0]!.id }] })
      .expect(200);
    const history = await db.enrollment.findMany({ where: { studentId: created.body.id }, orderBy: { enrolledOn: "asc" }, include: { academicYear: true, class: true } });
    expect(history.map((h) => `${h.academicYear.name}:${h.class.code}:${h.status}`)).toEqual(["2026:C7:PROMOTED", "2027:C8:ACTIVE"]);
    expect(history[1]!.previousEnrollmentId).toBe(first.id);
    // The old placement is frozen and can't be removed.
    await expect(db.enrollment.update({ where: { id: first.id }, data: { classId: c8!.id, sectionId: c8!.sections[0]!.id } })).rejects.toThrow();
    await expect(db.enrollment.delete({ where: { id: first.id } })).rejects.toThrow();
  });

  it("AC-07 · published results are immutable except through an audited revision", async () => {
    const ec = await db.examClass.findFirstOrThrow({ where: { tenantId: fx.a.id, resultStatus: "PUBLISHED" } });
    const r = await db.result.findFirstOrThrow({ where: { examClassId: ec.id } });
    await expect(db.result.update({ where: { id: r.id }, data: { gpa: 5 } })).rejects.toThrow(/frozen/);
    const mark = await db.mark.findFirstOrThrow({ where: { component: { examSubject: { examClassId: ec.id } }, studentId: r.studentId, value: { not: null } } });
    await expect(db.mark.update({ where: { id: mark.id }, data: { value: 1 } })).rejects.toThrow(/locked|frozen/);
    const detail = await api(app).get(`${T}/exam-classes/${ec.id}`).set(bearer(ownerA)).expect(200);
    const subject = detail.body.subjects[0];
    await api(app)
      .put(`${T}/exam-classes/${ec.id}/marks`)
      .set(bearer(ownerA))
      .send({ sectionId: detail.body.sections[0].id, subjectId: subject.subjectId, entries: [{ studentId: r.studentId, componentId: subject.components[0].id, value: 1 }] })
      .expect(409);
    // Portals show it unchanged.
    expect((await db.result.findUniqueOrThrow({ where: { id: r.id } })).gpa.toString()).toBe(r.gpa.toString());
  });

  it("AC-08 · grading scales are versioned: published bands are frozen and results keep their pinned version", async () => {
    const band = await db.gradeBand.findFirstOrThrow({ where: { version: { status: "PUBLISHED", gradingScale: { institutionId: fx.dic.id } } } });
    await expect(db.gradeBand.update({ where: { id: band.id }, data: { gradePoint: 4.5 } })).rejects.toThrow(/published grading version/);
    const published = await db.examClass.findFirstOrThrow({ where: { tenantId: fx.a.id, resultStatus: "PUBLISHED" }, include: { exam: true } });
    const before = await db.result.findMany({ where: { examClassId: published.id }, orderBy: { id: "asc" }, select: { gpa: true, letter: true, gradingVersionId: true } });
    const scale = await db.gradingScale.findFirstOrThrow({ where: { institutionId: fx.dic.id } });
    const v = await api(app).post(`${T}/grading-scales/${scale.id}/versions`).set(bearer(ownerA)).send({ bands: BD_GPA5_BANDS.map((b) => (b.letter === "A+" ? { ...b, minPercent: 90 } : b)), effectiveFrom: "2027-02-01" });
    if (v.status === 201) await api(app).post(`${T}/grading-versions/${v.body.id}/publish`).set(bearer(ownerA)).expect(200);
    const after = await db.result.findMany({ where: { examClassId: published.id }, orderBy: { id: "asc" }, select: { gpa: true, letter: true, gradingVersionId: true } });
    expect(after).toEqual(before);
    expect(new Set(after.map((x) => x.gradingVersionId))).toEqual(new Set([published.exam.gradingVersionId]));
  });

  it("AC-09 · payment webhooks are verified and idempotent", async () => {
    const inv = await db.invoice.findFirstOrThrow({ where: { tenantId: fx.a.id, status: "ISSUED" } });
    const due = inv.subtotalMinor - inv.discountMinor - inv.paidMinor;
    const init = await api(app).post(`${T}/finance/payments/online`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), invoiceId: inv.id, amountMinor: due.toString(), provider: "sandbox" }).expect(201);
    const ref = init.body.paymentId as string;
    const sign = (e: Record<string, string>) =>
      createHmac("sha256", process.env.GATEWAY_SANDBOX_SECRET!).update([e.merchantRef, e.providerTxnId, e.status, e.amountMinor, e.currency].join("|")).digest("hex");
    const forged = { merchantRef: ref, providerTxnId: "SBXNOTREAL01", status: "SUCCESS", amountMinor: due.toString(), currency: "BDT" };
    await api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", "f".repeat(64)).send(forged).expect(401);
    await api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", sign(forged)).send(forged).expect(409);
    expect((await db.payment.findUniqueOrThrow({ where: { id: ref } })).status).toBe("PENDING");
    await api(app).post(`/api/v1/public/gateway/sandbox/checkout/${ref}/pay`).expect(303);
    const paid = await db.payment.findUniqueOrThrow({ where: { id: ref }, include: { allocations: true } });
    expect(paid.status).toBe("CONFIRMED");
    const real = { merchantRef: ref, providerTxnId: paid.providerTxnId!, status: "SUCCESS", amountMinor: due.toString(), currency: "BDT" };
    const replays = await Promise.all([1, 2, 3].map(() => api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", sign(real)).send(real)));
    expect(replays.map((r) => r.body.status)).toEqual(["duplicate", "duplicate", "duplicate"]);
    expect(await db.paymentAllocation.count({ where: { paymentId: ref } })).toBe(paid.allocations.length);
    expect(await db.receipt.count({ where: { paymentId: ref } })).toBe(1);
  });

  it("AC-10 · financial records are immutable; reversals are single, linked and append-only", async () => {
    const pay = await db.payment.findFirstOrThrow({ where: { tenantId: fx.a.id, status: "CONFIRMED", method: "CASH", reversals: { none: {} } } });
    await expect(db.payment.delete({ where: { id: pay.id } })).rejects.toThrow(/cannot be deleted/);
    await expect(db.payment.update({ where: { id: pay.id }, data: { amountMinor: 1n } })).rejects.toThrow(/immutable/);
    const key = randomUUID();
    await api(app).post(`${T}/finance/payments/${pay.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: key, type: "REVERSAL", reason: "Acceptance test reversal" }).expect(200);
    await api(app).post(`${T}/finance/payments/${pay.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), type: "REVERSAL", reason: "Second reversal attempt" }).expect(409);
    const rev = await db.paymentReversal.findFirstOrThrow({ where: { paymentId: pay.id } });
    await expect(db.paymentReversal.update({ where: { id: rev.id }, data: { reason: "rewritten" } })).rejects.toThrow(/append-only/);
    await expect(db.paymentReversal.delete({ where: { id: rev.id } })).rejects.toThrow();
    const net = await db.paymentAllocation.aggregate({ where: { paymentId: pay.id }, _sum: { amountMinor: true } });
    expect(net._sum.amountMinor).toBe(0n);
    // The original payment and receipt are still there, marked reversed.
    const after = await db.payment.findUniqueOrThrow({ where: { id: pay.id }, include: { receipt: true } });
    expect(after.status).toBe("REVERSED");
    expect(after.receipt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "payment.reversed", targetId: pay.id } })).toBe(1);
  });

  it("AC-11 · private files are served only through short-lived signed URLs after an authorisation check", async () => {
    const intent = await api(app).post(`${T}/files/upload-intents`).set(bearer(ownerA)).send({ purpose: "ADMISSION_DOCUMENT", fileName: "birth.pdf", contentType: "application/pdf", sizeBytes: PDF.length }).expect(201);
    expect((await fetch(intent.body.uploadUrl, { method: "PUT", headers: intent.body.headers, body: PDF })).ok).toBe(true);
    await api(app).post(`${T}/files/${intent.body.fileId}/complete`).set(bearer(ownerA)).expect(200);
    const url = await api(app).get(`${T}/files/${intent.body.fileId}/url`).set(bearer(ownerA)).expect(200);
    expect(url.body.expiresInSeconds).toBeLessThanOrEqual(300);
    expect(url.body.url).toMatch(/X-Amz-Signature=/);
    expect(Number(new URL(url.body.url).searchParams.get("X-Amz-Expires"))).toBeLessThanOrEqual(300);
    expect(Buffer.from(await (await fetch(url.body.url)).arrayBuffer()).equals(PDF)).toBe(true);
    // No permission (teacher), another tenant, no signature, tampered signature → no file.
    await api(app).get(`${T}/files/${intent.body.fileId}/url`).set(bearer(teacherToken)).expect(404);
    await api(app).get(`${T}/files/${intent.body.fileId}/url`).set(bearer(ownerB)).expect(404);
    expect((await fetch(url.body.url.split("?")[0])).status).toBe(403);
    expect((await fetch(url.body.url.replace(/X-Amz-Signature=[0-9a-f]{8}/, "X-Amz-Signature=00000000"))).status).toBe(403);
  });

  it("AC-12 · refresh tokens rotate, replay revokes the family, logout revokes immediately", async () => {
    const s = await login(app, "accounts@dhaka-ideal.test");
    const r1 = await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(200);
    expect(r1.body.refreshToken).not.toBe(s.refreshToken);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s.refreshToken }).expect(401);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: r1.body.refreshToken }).expect(401);
    await api(app).get("/api/v1/auth/me").set(bearer(r1.body.accessToken)).expect(401);

    const s2 = await login(app, "accounts@dhaka-ideal.test");
    await api(app).post("/api/v1/auth/logout").set(bearer(s2.accessToken)).expect(204);
    await api(app).get("/api/v1/auth/me").set(bearer(s2.accessToken)).expect(401);
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: s2.refreshToken }).expect(401);

    const [d1, d2] = [await login(app, "accounts@dhaka-ideal.test"), await login(app, "accounts@dhaka-ideal.test")];
    await api(app).post("/api/v1/auth/logout-all").set(bearer(d1.accessToken)).expect((r) => expect([200, 204]).toContain(r.status));
    await api(app).post("/api/v1/auth/refresh").send({ refreshToken: d2.refreshToken }).expect(401);
    const stored = await db.refreshToken.findMany({ where: { user: { email: "accounts@dhaka-ideal.test" } }, take: 5 });
    expect(stored.every((t) => !JSON.stringify(t).includes(d2.refreshToken))).toBe(true);
  });
});
