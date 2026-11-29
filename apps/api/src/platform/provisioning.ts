import {
  entitlementsSchema,
  PERMISSIONS,
  TENANT_ROLE_PERMISSIONS,
  TENANT_ROLE_TEMPLATES,
  TENANT_ROLES,
  type Permission,
} from "@shikkhadesk/shared";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import type { TenantStatus } from "../generated/prisma/client.js";

type Tx = Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0];

/** Keeps the DB permission catalog identical to @shikkhadesk/shared (idempotent). */
export async function syncPermissionCatalog(db: Pick<ControlPrismaClient, "permission">) {
  for (const [key, description] of Object.entries(PERMISSIONS) as [Permission, string][]) {
    const module = key.split(".")[0]!;
    await db.permission.upsert({ where: { key }, create: { key, description, module }, update: { description, module } });
  }
}

export interface ProvisionTenantInput {
  name: string;
  slug: string;
  planCode: string;
  timezone?: string;
  defaultLocale?: string;
  status?: TenantStatus;
  owner: { email?: string; phone?: string; fullName: string; passwordHash?: string | null };
  createdById?: string | null;
}

/**
 * FR-010: creates a tenant with its own copy of every system role, a subscription with
 * materialised plan entitlements, and an owner membership — atomically.
 */
export async function provisionTenant(tx: Tx, input: ProvisionTenantInput) {
  const plan = await tx.subscriptionPlan.findUniqueOrThrow({ where: { code: input.planCode } });
  const entitlements = entitlementsSchema.parse(plan.entitlements);
  const trial = (input.status ?? "TRIAL") === "TRIAL";
  const now = new Date();
  const periodEnd = new Date(now);
  if (trial) periodEnd.setDate(periodEnd.getDate() + 30);
  else periodEnd.setFullYear(periodEnd.getFullYear() + (plan.billingInterval === "YEARLY" ? 1 : 0), periodEnd.getMonth() + (plan.billingInterval === "MONTHLY" ? 1 : 0));

  const tenant = await tx.tenant.create({
    data: {
      name: input.name,
      slug: input.slug,
      status: input.status ?? "TRIAL",
      timezone: input.timezone ?? "Asia/Dhaka",
      defaultLocale: input.defaultLocale ?? "bn",
    },
  });

  const roleIds = new Map<string, string>();
  for (const key of TENANT_ROLES) {
    const tpl = TENANT_ROLE_TEMPLATES[key];
    const role = await tx.role.create({
      data: { tenantId: tenant.id, key, name: tpl.name.en, nameBn: tpl.name.bn, isSystem: true },
      select: { id: true },
    });
    roleIds.set(key, role.id);
    await tx.rolePermission.createMany({
      data: TENANT_ROLE_PERMISSIONS[key].map((permissionKey) => ({ tenantId: tenant.id, roleId: role.id, permissionKey })),
    });
  }

  const subscription = await tx.subscription.create({
    data: {
      tenantId: tenant.id,
      planId: plan.id,
      status: trial ? "TRIALING" : "ACTIVE",
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      trialEndsAt: trial ? periodEnd : null,
    },
  });
  await tx.subscriptionEntitlement.createMany({
    data: [
      { tenantId: tenant.id, subscriptionId: subscription.id, featureKey: "max_students", limitValue: entitlements.maxStudents },
      { tenantId: tenant.id, subscriptionId: subscription.id, featureKey: "max_campuses", limitValue: entitlements.maxCampuses },
      ...entitlements.features.map((f) => ({ tenantId: tenant.id, subscriptionId: subscription.id, featureKey: `feature.${f}` })),
    ],
  });

  const ownerWhere = input.owner.email ? { email: input.owner.email } : { phone: input.owner.phone! };
  const owner =
    (await tx.user.findUnique({ where: ownerWhere, select: { id: true, passwordHash: true } })) ??
    (await tx.user.create({
      data: { ...ownerWhere, fullName: input.owner.fullName, passwordHash: input.owner.passwordHash ?? null },
      select: { id: true, passwordHash: true },
    }));
  const membership = await tx.membership.create({
    data: {
      tenantId: tenant.id,
      userId: owner.id,
      status: owner.passwordHash ? "ACTIVE" : "INVITED",
      activatedAt: owner.passwordHash ? now : null,
      createdById: input.createdById ?? null,
    },
  });
  await tx.membershipRole.create({
    data: { tenantId: tenant.id, membershipId: membership.id, roleId: roleIds.get("TENANT_OWNER")!, scopeType: "TENANT", grantedById: input.createdById ?? null },
  });
  await tx.auditLog.create({
    data: {
      tenantId: tenant.id,
      actorType: input.createdById ? "PLATFORM_USER" : "SYSTEM",
      actorUserId: input.createdById ?? null,
      action: "tenant.provisioned",
      targetType: "tenant",
      targetId: tenant.id,
      metadata: { plan: plan.code, slug: tenant.slug },
    },
  });

  return { tenant, subscription, ownerUserId: owner.id, ownerMembershipId: membership.id, roleIds };
}
