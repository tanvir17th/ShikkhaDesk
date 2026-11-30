/**
 * Development / test seed. Runs as the schema OWNER (DATABASE_URL).
 *   pnpm --filter @shikkhadesk/api db:reset && pnpm --filter @shikkhadesk/api db:seed
 *
 * Two fully isolated tenants with multi-role and multi-tenant users. All addresses use
 * the reserved .test TLD; the shared dev password is printed at the end.
 */
import "dotenv/config";
import type { TenantRoleKey } from "@shikkhadesk/shared";
import { createControlClient } from "../src/database/prisma.factory.js";
import { PasswordService } from "../src/identity/password.service.js";
import { provisionTenant, syncPermissionCatalog } from "../src/platform/provisioning.js";
import { seedAcademics } from "./seed-academics.js";
import { seedAssessments } from "./seed-assessments.js";
import { seedFinance } from "./seed-finance.js";
import { seedPhase6 } from "./seed-phase6.js";

/**
 * Dev/test: the documented password. A live DEMO deployment must opt in explicitly
 * (SEED_DEMO=true) AND choose its own password (SEED_DEMO_PASSWORD) — the public dev password
 * is never used on the internet. Layers only insert what is missing: never wipes data.
 */
const production = process.env.NODE_ENV === "production";
const demo = process.env.SEED_DEMO === "true";
export const SEED_PASSWORD = process.env.SEED_DEMO_PASSWORD || "ShikkhaDesk@2026!";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
if (production && !demo) throw new Error("Refusing to seed a production database (set SEED_DEMO=true for a demo deployment)");
if (production && (!process.env.SEED_DEMO_PASSWORD || process.env.SEED_DEMO_PASSWORD.length < 12)) {
  throw new Error("SEED_DEMO_PASSWORD (12+ characters) is required to seed demo accounts in production");
}
const SUPER_ADMIN_EMAIL = process.env.SEED_SUPERADMIN_EMAIL || "superadmin@shikkhadesk.test";

const db = createControlClient(url);
const passwords = new PasswordService();

/** Layered: each layer runs only if its data is missing, so existing dev DBs upgrade in place. */
/** Phone logins created by this seed (email logins are the reserved .test / example.test addresses). */
const SEEDED_PHONES = ["01711000101", "01811000201", "01911000301"];

/**
 * One-time, explicit: give every DEMO account the current SEED_DEMO_PASSWORD (the seed only sets
 * passwords when it creates accounts). Touches only seeded identities and signs them out.
 */
async function resetDemoPasswords() {
  const guardianLogins = await db.guardian.findMany({ where: { userId: { not: null }, tenant: { slug: { in: ["dhaka-ideal", "ctg-model"] } } }, select: { userId: true } });
  const where = {
    OR: [
      { email: { endsWith: ".test" } },
      { email: SUPER_ADMIN_EMAIL },
      { phone: { in: SEEDED_PHONES } },
      { id: { in: guardianLogins.map((g) => g.userId!) } },
    ],
  };
  const users = await db.user.findMany({ where, select: { id: true } });
  const ids = users.map((u) => u.id);
  await db.user.updateMany({ where: { id: { in: ids } }, data: { passwordHash: await passwords.hash(SEED_PASSWORD) } });
  await db.refreshToken.updateMany({ where: { userId: { in: ids }, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "password_reset" } });
  console.log(`Demo passwords reset for ${ids.length} accounts (their sessions were signed out).`);
}

async function main() {
  if (process.env.SEED_DEMO_RESET_PASSWORDS === "true") await resetDemoPasswords();
  if ((await db.tenant.count()) === 0) await seedIdentity();
  else console.log("Identity seed skipped: tenants already present.");
  await seedAcademics(db);
  await seedAssessments(db);
  await seedFinance(db);
  await seedPhase6(db, () => passwords.hash(SEED_PASSWORD));
}

async function seedIdentity() {
  const hash = await passwords.hash(SEED_PASSWORD);

  await syncPermissionCatalog(db);
  await db.subscriptionPlan.createMany({
    data: [
      { code: "STARTER", name: "Starter", priceMinor: 2_400_000n, entitlements: { maxStudents: 300, maxCampuses: 1, features: ["attendance", "exams", "fees"] } },
      { code: "GROWTH", name: "Growth", priceMinor: 9_600_000n, entitlements: { maxStudents: 2000, maxCampuses: 5, features: ["attendance", "exams", "fees", "portals", "sms"] } },
      { code: "ENTERPRISE", name: "Enterprise", priceMinor: 30_000_000n, entitlements: { maxStudents: null, maxCampuses: null, features: ["attendance", "exams", "fees", "portals", "sms", "api", "sso"] } },
    ],
  });

  // ── Platform staff ────────────────────────────────────────────────────────
  const superAdmin = await db.user.create({ data: { email: SUPER_ADMIN_EMAIL, fullName: "Platform Super Admin", passwordHash: hash } });
  await db.platformRoleAssignment.create({ data: { userId: superAdmin.id, role: "SAAS_SUPER_ADMIN" } });
  const support = await db.user.create({ data: { email: "support@shikkhadesk.test", fullName: "Support Operator", passwordHash: hash } });
  await db.platformRoleAssignment.create({ data: { userId: support.id, role: "SAAS_SUPPORT_OPERATOR" } });

  // ── Tenant A: Dhaka Ideal College ─────────────────────────────────────────
  const a = await db.$transaction((tx) =>
    provisionTenant(tx, {
      name: "Dhaka Ideal College",
      slug: "dhaka-ideal",
      planCode: "GROWTH",
      status: "ACTIVE",
      owner: { email: "principal@dhaka-ideal.test", fullName: "Prof. Kamrul Hasan", passwordHash: hash },
    }),
  );
  const dic = await db.institution.create({ data: { tenantId: a.tenant.id, code: "DIC", name: "Dhaka Ideal College", nameBn: "ঢাকা আইডিয়াল কলেজ", type: "COLLEGE" } });
  const motijheel = await db.campus.create({ data: { tenantId: a.tenant.id, institutionId: dic.id, code: "MOT", name: "Motijheel Campus", address: "Motijheel, Dhaka" } });
  const mirpur = await db.campus.create({ data: { tenantId: a.tenant.id, institutionId: dic.id, code: "MIR", name: "Mirpur Campus", address: "Mirpur 10, Dhaka" } });

  // ── Tenant B: Chattogram Model School ─────────────────────────────────────
  const b = await db.$transaction((tx) =>
    provisionTenant(tx, {
      name: "Chattogram Model School",
      slug: "ctg-model",
      planCode: "STARTER",
      status: "TRIAL",
      owner: { email: "headmaster@ctg-model.test", fullName: "Nasrin Sultana", passwordHash: hash },
    }),
  );
  const cms = await db.institution.create({ data: { tenantId: b.tenant.id, code: "CMS", name: "Chattogram Model School", nameBn: "চট্টগ্রাম মডেল স্কুল", type: "SCHOOL" } });
  const agrabad = await db.campus.create({ data: { tenantId: b.tenant.id, institutionId: cms.id, code: "AGR", name: "Agrabad Campus", address: "Agrabad C/A, Chattogram" } });

  type Scope = { scopeType: "TENANT" } | { scopeType: "INSTITUTION"; institutionId: string } | { scopeType: "CAMPUS"; campusId: string; institutionId: string };
  const tenants = { a, b };
  async function member(
    who: { email?: string; phone?: string; fullName: string },
    tenantKey: keyof typeof tenants,
    grants: [TenantRoleKey, Scope][],
    status: "ACTIVE" | "SUSPENDED" = "ACTIVE",
  ) {
    const t = tenants[tenantKey];
    const where = who.email ? { email: who.email } : { phone: who.phone! };
    const user = (await db.user.findUnique({ where })) ?? (await db.user.create({ data: { ...where, fullName: who.fullName, passwordHash: hash } }));
    const m = await db.membership.create({
      data: { tenantId: t.tenant.id, userId: user.id, status, activatedAt: new Date(), suspendedAt: status === "SUSPENDED" ? new Date() : null },
    });
    for (const [roleKey, scope] of grants) {
      await db.membershipRole.create({
        data: {
          tenantId: t.tenant.id,
          membershipId: m.id,
          roleId: t.roleIds.get(roleKey)!,
          scopeType: scope.scopeType,
          institutionId: "institutionId" in scope ? scope.institutionId : null,
          campusId: "campusId" in scope ? scope.campusId : null,
        },
      });
    }
    return user;
  }

  await member({ email: "admin@dhaka-ideal.test", fullName: "Shafiqul Islam" }, "a", [["INSTITUTION_ADMIN", { scopeType: "INSTITUTION", institutionId: dic.id }]]);
  await member({ email: "mirpur.admin@dhaka-ideal.test", fullName: "Farhana Yasmin" }, "a", [["CAMPUS_ADMIN", { scopeType: "CAMPUS", campusId: mirpur.id, institutionId: dic.id }]]);
  await member({ email: "accounts@dhaka-ideal.test", fullName: "Abdul Mannan" }, "a", [["ACCOUNTANT", { scopeType: "TENANT" }]]);
  await member({ phone: "01711000101", fullName: "Tanvir Ahmed" }, "a", [["STUDENT", { scopeType: "CAMPUS", campusId: motijheel.id, institutionId: dic.id }]]);
  // Multi-role in A and a member of B too (tenant switching, FR-006).
  const rahima = { email: "rahima.akter@example.test", fullName: "Rahima Akter" };
  await member(rahima, "a", [
    ["TEACHER", { scopeType: "CAMPUS", campusId: motijheel.id, institutionId: dic.id }],
    ["ACADEMIC_COORDINATOR", { scopeType: "INSTITUTION", institutionId: dic.id }],
  ]);
  await member(rahima, "b", [["TEACHER", { scopeType: "CAMPUS", campusId: agrabad.id, institutionId: cms.id }]]);

  await member({ phone: "01811000201", fullName: "Jahangir Alam" }, "b", [["ADMISSION_OFFICER", { scopeType: "INSTITUTION", institutionId: cms.id }]]);
  await member({ phone: "01911000301", fullName: "Selina Begum" }, "b", [["GUARDIAN", { scopeType: "CAMPUS", campusId: agrabad.id, institutionId: cms.id }]]);
  await member({ email: "former.teacher@ctg-model.test", fullName: "Mizanur Rahman" }, "b", [["TEACHER", { scopeType: "CAMPUS", campusId: agrabad.id, institutionId: cms.id }]], "SUSPENDED");

  await db.saasInvoice.create({
    data: {
      tenantId: a.tenant.id,
      subscriptionId: a.subscription.id,
      number: "SD-2026-000001",
      status: "PAID",
      subtotalMinor: 9_600_000n,
      totalMinor: 9_600_000n,
      periodStart: a.subscription.currentPeriodStart,
      periodEnd: a.subscription.currentPeriodEnd,
      issuedAt: new Date(),
      paidAt: new Date(),
      providerRef: "manual-bank-transfer",
    },
  });

  console.log(production ? "\nSeeded ShikkhaDesk demo (password for every account: the SEED_DEMO_PASSWORD you set)\n" : `\nSeeded ShikkhaDesk (dev password for every account: ${SEED_PASSWORD})\n`);
  console.table([
    { login: SUPER_ADMIN_EMAIL, tenant: "—", roles: "SAAS_SUPER_ADMIN" },
    { login: "support@shikkhadesk.test", tenant: "—", roles: "SAAS_SUPPORT_OPERATOR" },
    { login: "principal@dhaka-ideal.test", tenant: "dhaka-ideal", roles: "TENANT_OWNER" },
    { login: "admin@dhaka-ideal.test", tenant: "dhaka-ideal", roles: "INSTITUTION_ADMIN @ DIC" },
    { login: "mirpur.admin@dhaka-ideal.test", tenant: "dhaka-ideal", roles: "CAMPUS_ADMIN @ Mirpur" },
    { login: "accounts@dhaka-ideal.test", tenant: "dhaka-ideal", roles: "ACCOUNTANT" },
    { login: "01711000101", tenant: "dhaka-ideal", roles: "STUDENT @ Motijheel" },
    { login: "rahima.akter@example.test", tenant: "dhaka-ideal + ctg-model", roles: "TEACHER+COORDINATOR (A), TEACHER (B)" },
    { login: "headmaster@ctg-model.test", tenant: "ctg-model", roles: "TENANT_OWNER" },
    { login: "01811000201", tenant: "ctg-model", roles: "ADMISSION_OFFICER @ CMS" },
    { login: "01911000301", tenant: "ctg-model", roles: "GUARDIAN @ Agrabad" },
    { login: "former.teacher@ctg-model.test", tenant: "ctg-model", roles: "TEACHER (membership SUSPENDED)" },
  ]);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
