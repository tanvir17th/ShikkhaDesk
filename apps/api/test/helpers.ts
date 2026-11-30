import "reflect-metadata";
import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import pg from "pg";
import request from "supertest";
import { AppModule } from "../src/app.module.js";
import { configureApp } from "../src/bootstrap.js";
import { createControlClient } from "../src/database/prisma.factory.js";

export const PASSWORD = "ShikkhaDesk@2026!";

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: ["error"] });
  configureApp(app);
  await app.init();
  return app;
}

export const api = (app: INestApplication) => request(app.getHttpServer());

export async function login(app: INestApplication, identifier: string, extra: Record<string, unknown> = {}) {
  const res = await api(app).post("/api/v1/auth/login").send({ identifier, password: PASSWORD, ...extra });
  if (res.status !== 200) throw new Error(`login ${identifier} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { accessToken: string; refreshToken: string; activeTenantId: string | null; memberships: { tenantId: string; tenantSlug: string }[] };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

/** Schema owner — for fixtures and assertions that must see every tenant. */
export const ownerDb = () => createControlClient(process.env.DATABASE_URL!);

/** Raw connection as the RLS-restricted runtime role (no Prisma in between). */
export const appRolePool = () => new pg.Pool({ connectionString: process.env.APP_DATABASE_URL, max: 1 });

export async function fixtures(db: ReturnType<typeof ownerDb>) {
  const [a, b] = await Promise.all([
    db.tenant.findUniqueOrThrow({ where: { slug: "dhaka-ideal" } }),
    db.tenant.findUniqueOrThrow({ where: { slug: "ctg-model" } }),
  ]);
  const campus = async (code: string) => db.campus.findFirstOrThrow({ where: { code } });
  const membershipOf = async (tenantId: string, who: { email?: string; phone?: string }) =>
    db.membership.findFirstOrThrow({ where: { tenantId, user: who } });
  return {
    a,
    b,
    motijheel: await campus("MOT"),
    mirpur: await campus("MIR"),
    agrabad: await campus("AGR"),
    dic: await db.institution.findFirstOrThrow({ where: { code: "DIC" } }),
    cms: await db.institution.findFirstOrThrow({ where: { code: "CMS" } }),
    membershipOf,
  };
}

/**
 * Idempotent fixture: a teacher-ONLY member (TEACHER role at one campus) with an employee
 * record, teacher profile and a subject assignment. Several test files may call it.
 */
export async function ensureTeacher(db: ReturnType<typeof ownerDb>, o: { email: string; fullName: string; classCode: string; sectionName: string; subjectCode: string }) {
  const { PasswordService } = await import("../src/identity/password.service.js");
  const inst = await db.institution.findFirstOrThrow({ where: { code: "DIC" } });
  const tenantId = inst.tenantId;
  const section = await db.section.findFirstOrThrow({ where: { name: o.sectionName, class: { code: o.classCode, institutionId: inst.id } } });
  const subject = await db.subject.findFirstOrThrow({ where: { institutionId: inst.id, code: o.subjectCode } });
  const year = await db.academicYear.findFirstOrThrow({ where: { institutionId: inst.id, name: "2026" } });
  const user =
    (await db.user.findUnique({ where: { email: o.email } })) ??
    (await db.user.create({ data: { email: o.email, fullName: o.fullName, passwordHash: await new PasswordService().hash(PASSWORD) } }));
  const membership =
    (await db.membership.findUnique({ where: { tenantId_userId: { tenantId, userId: user.id } } })) ??
    (await db.membership.create({ data: { tenantId, userId: user.id, status: "ACTIVE", activatedAt: new Date() } }));
  const role = await db.role.findFirstOrThrow({ where: { tenantId, key: "TEACHER" } });
  if (!(await db.membershipRole.findFirst({ where: { membershipId: membership.id, roleId: role.id } }))) {
    await db.membershipRole.create({ data: { tenantId, membershipId: membership.id, roleId: role.id, scopeType: "CAMPUS", campusId: section.campusId, institutionId: inst.id } });
  }
  const employee =
    (await db.employee.findFirst({ where: { tenantId, userId: user.id } })) ??
    (await db.employee.create({ data: { tenantId, employeeNo: `EMP-T${String(Date.now()).slice(-6)}`, fullName: o.fullName, designation: "Assistant Teacher", campusId: section.campusId, phone: "01799123456", joinDate: new Date("2020-01-01"), userId: user.id } }));
  const teacher = (await db.teacherProfile.findFirst({ where: { employeeId: employee.id } })) ?? (await db.teacherProfile.create({ data: { tenantId, employeeId: employee.id, specialization: o.subjectCode } }));
  const existing = await db.teacherAssignment.findFirst({ where: { sectionId: section.id, subjectId: subject.id, effectiveTo: null } });
  if (!existing) {
    await db.teacherAssignment.create({ data: { tenantId, teacherId: teacher.id, academicYearId: year.id, sectionId: section.id, subjectId: subject.id, role: "SUBJECT_TEACHER", effectiveFrom: new Date("2026-01-01") } });
  } else if (existing.teacherId !== teacher.id) {
    throw new Error(`fixture: ${o.classCode}-${o.sectionName} ${o.subjectCode} already taught by someone else`);
  }
  return { user, section, subject, teacher, tenantId, institution: inst };
}

export const PURE_TEACHER = { email: "nusrat.jahan@example.test", fullName: "Nusrat Jahan", classCode: "C9", sectionName: "B", subjectCode: "PHY" };
