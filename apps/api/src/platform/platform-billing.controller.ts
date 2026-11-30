import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, Patch, Post, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  entitlementsSchema,
  planSchema,
  planUpdateSchema,
  saasInvoiceActionSchema,
  saasInvoiceCreateSchema,
  saasInvoiceListQuerySchema,
  subscriptionUpdateSchema,
  type PlanInput,
} from "@shikkhadesk/shared";
import { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { CurrentPrincipal, RequirePermissions } from "../authz/decorators.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { ControlPrismaClient } from "../database/prisma.factory.js";
import type { Prisma, SaasInvoiceStatus, SubscriptionPlan } from "../generated/prisma/client.js";

type Tx = Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0];
const day = (iso: string) => new Date(`${iso}T00:00:00+06:00`);
const planView = (p: SubscriptionPlan & { _count?: { subscriptions: number } }) => ({
  id: p.id, code: p.code, name: p.name, priceMinor: p.priceMinor.toString(), currency: p.currency, billingInterval: p.billingInterval,
  entitlements: p.entitlements, isActive: p.isActive, subscriptions: p._count?.subscriptions ?? 0, updatedAt: p.updatedAt.toISOString(),
});

/** Plan entitlements are materialised per subscription (source PLAN); overrides survive plan changes. */
export async function materialiseEntitlements(tx: Tx, tenantId: string, subscriptionId: string, raw: unknown) {
  const e = entitlementsSchema.parse(raw);
  await tx.subscriptionEntitlement.deleteMany({ where: { subscriptionId, source: "PLAN" } });
  await tx.subscriptionEntitlement.createMany({
    data: [
      { tenantId, subscriptionId, featureKey: "max_students", limitValue: e.maxStudents },
      { tenantId, subscriptionId, featureKey: "max_campuses", limitValue: e.maxCampuses },
      ...e.features.map((f) => ({ tenantId, subscriptionId, featureKey: `feature.${f}` })),
    ],
  });
}

/** Allowed SaaS invoice moves (DRAFT → OPEN → PAID / VOID / UNCOLLECTIBLE). */
const INVOICE_FLOW: Record<SaasInvoiceStatus, SaasInvoiceStatus[]> = { DRAFT: ["OPEN", "VOID"], OPEN: ["PAID", "VOID", "UNCOLLECTIBLE"], PAID: [], VOID: [], UNCOLLECTIBLE: ["PAID"] };

/**
 * FR-011 – FR-016: plans, tenant subscriptions and SaaS invoices. This is the platform's own
 * revenue, in its own tables — it never touches institution → student fee ledgers (BR-008).
 */
@ApiTags("platform")
@ApiBearerAuth()
@Controller({ path: "platform", version: "1" })
export class PlatformBillingController {
  constructor(
    @Inject(CONTROL_DB) private readonly db: ControlPrismaClient,
    private readonly audit: AuditService,
  ) {}

  private log(tx: Tx | undefined, p: Principal, tenantId: string | null, action: string, targetType: string, targetId: string, metadata: Prisma.InputJsonValue) {
    return this.audit.control({ tenantId, actorType: "PLATFORM_USER", actorUserId: p.userId, action, targetType, targetId, metadata }, tx);
  }

  // ── Plans ───────────────────────────────────────────────────────────────────
  @Get("plans")
  @RequirePermissions("platform.billing.read")
  async plans() {
    return (await this.db.subscriptionPlan.findMany({ orderBy: [{ isActive: "desc" }, { priceMinor: "asc" }], include: { _count: { select: { subscriptions: true } } } })).map(planView);
  }

  @Post("plans")
  @RequirePermissions("platform.plans.manage")
  async createPlan(@CurrentPrincipal() p: Principal, @Body({ schema: planSchema }) body: PlanInput) {
    return this.db.$transaction(async (tx) => {
      const plan = await tx.subscriptionPlan.create({ data: { ...body, entitlements: body.entitlements as Prisma.InputJsonValue } });
      await this.log(tx, p, null, "plan.created", "subscription_plan", plan.id, { code: plan.code, priceMinor: plan.priceMinor.toString(), currency: plan.currency });
      return planView(plan);
    });
  }

  /**
   * Editing a plan changes it for NEW subscriptions and plan changes. Existing subscriptions keep
   * their materialised entitlements unless `applyToExisting` is set (explicit, audited).
   */
  @Patch("plans/:id")
  @RequirePermissions("platform.plans.manage")
  async updatePlan(
    @CurrentPrincipal() p: Principal,
    @Param("id", { schema: z.uuid() }) id: string,
    @Body({ schema: planUpdateSchema.and(z.object({ applyToExisting: z.boolean().default(false) })) }) body: z.infer<typeof planUpdateSchema> & { applyToExisting: boolean },
  ) {
    const { applyToExisting, ...data } = body;
    return this.db.$transaction(async (tx) => {
      const before = await tx.subscriptionPlan.findUnique({ where: { id } });
      if (!before) throw new AppException("NOT_FOUND", "Plan not found.");
      const plan = await tx.subscriptionPlan.update({ where: { id }, data: { ...data, ...(data.entitlements ? { entitlements: data.entitlements as Prisma.InputJsonValue } : {}) } });
      let applied = 0;
      if (applyToExisting && data.entitlements) {
        for (const s of await tx.subscription.findMany({ where: { planId: id, status: { in: ["TRIALING", "ACTIVE", "PAST_DUE", "GRACE"] } }, select: { id: true, tenantId: true } })) {
          await materialiseEntitlements(tx, s.tenantId, s.id, data.entitlements);
          applied++;
        }
      }
      await this.log(tx, p, null, "plan.updated", "subscription_plan", id, { code: plan.code, changed: Object.keys(data), appliedToSubscriptions: applied });
      return { ...planView(plan), appliedToSubscriptions: applied };
    });
  }

  // ── Subscriptions ─────────────────────────────────────────────────────────────
  @Get("subscriptions")
  @RequirePermissions("platform.billing.read")
  async subscriptions() {
    const rows = await this.db.subscription.findMany({
      orderBy: [{ status: "asc" }, { currentPeriodEnd: "asc" }],
      take: 500,
      include: { tenant: { select: { id: true, name: true, slug: true, status: true } }, plan: { select: { code: true, name: true, currency: true, priceMinor: true, billingInterval: true } }, entitlements: { where: { featureKey: "max_students", effectiveTo: null } } },
    });
    const students = await this.db.student.groupBy({ by: ["tenantId"], where: { status: "ACTIVE" }, _count: { _all: true } });
    const used = new Map(students.map((s) => [s.tenantId, s._count._all]));
    return rows.map((s) => ({
      id: s.id, status: s.status, tenant: s.tenant, plan: { ...s.plan, priceMinor: s.plan.priceMinor.toString() },
      currentPeriodStart: s.currentPeriodStart.toISOString(), currentPeriodEnd: s.currentPeriodEnd.toISOString(),
      trialEndsAt: s.trialEndsAt?.toISOString() ?? null, graceEndsAt: s.graceEndsAt?.toISOString() ?? null, canceledAt: s.canceledAt?.toISOString() ?? null,
      seats: { used: used.get(s.tenantId) ?? 0, limit: s.entitlements.find((e) => e.source === "OVERRIDE")?.limitValue ?? s.entitlements[0]?.limitValue ?? null },
    }));
  }

  @Patch("subscriptions/:id")
  @RequirePermissions("platform.billing.manage")
  async updateSubscription(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string, @Body({ schema: subscriptionUpdateSchema }) body: z.infer<typeof subscriptionUpdateSchema>) {
    return this.db.$transaction(async (tx) => {
      const s = await tx.subscription.findUnique({ where: { id }, include: { plan: true } });
      if (!s) throw new AppException("NOT_FOUND", "Subscription not found.");
      const data: Prisma.SubscriptionUpdateInput = {};
      if (body.planCode && body.planCode !== s.plan.code) {
        const plan = await tx.subscriptionPlan.findUnique({ where: { code: body.planCode } });
        if (!plan?.isActive) throw new AppException("VALIDATION_FAILED", "Choose an active plan.");
        data.plan = { connect: { id: plan.id } };
        await materialiseEntitlements(tx, s.tenantId, s.id, plan.entitlements);
      }
      if (body.status) {
        data.status = body.status;
        if (body.status === "CANCELED") data.canceledAt = new Date();
      }
      if (body.currentPeriodEnd) {
        if (day(body.currentPeriodEnd) <= s.currentPeriodStart) throw new AppException("VALIDATION_FAILED", "The renewal date must be after the period start.");
        data.currentPeriodEnd = day(body.currentPeriodEnd);
      }
      if (body.trialEndsAt !== undefined) data.trialEndsAt = body.trialEndsAt ? day(body.trialEndsAt) : null;
      if (body.graceEndsAt !== undefined) data.graceEndsAt = body.graceEndsAt ? day(body.graceEndsAt) : null;
      if ((body.status ?? s.status) === "GRACE" && !(body.graceEndsAt ?? s.graceEndsAt)) throw new AppException("VALIDATION_FAILED", "Set when the grace period ends.");
      const u = await tx.subscription.update({ where: { id }, data, include: { plan: { select: { code: true } } } });
      await this.log(tx, p, s.tenantId, "subscription.updated", "subscription", id, {
        reason: body.reason,
        from: { plan: s.plan.code, status: s.status, periodEnd: s.currentPeriodEnd.toISOString() },
        to: { plan: u.plan.code, status: u.status, periodEnd: u.currentPeriodEnd.toISOString(), trialEndsAt: u.trialEndsAt?.toISOString() ?? null, graceEndsAt: u.graceEndsAt?.toISOString() ?? null },
      });
      return { id, status: u.status, plan: u.plan.code, currentPeriodEnd: u.currentPeriodEnd.toISOString(), trialEndsAt: u.trialEndsAt?.toISOString() ?? null, graceEndsAt: u.graceEndsAt?.toISOString() ?? null };
    });
  }

  // ── SaaS invoices (separate from student fees, BR-008) ────────────────────────
  @Get("invoices")
  @RequirePermissions("platform.billing.read")
  async invoices(@Query({ schema: saasInvoiceListQuerySchema }) q: z.infer<typeof saasInvoiceListQuerySchema>) {
    const rows = await this.db.saasInvoice.findMany({
      where: { ...(q.status ? { status: q.status } : {}), ...(q.tenantId ? { tenantId: q.tenantId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { tenant: { select: { id: true, name: true, slug: true } } },
    });
    return rows.map((i) => ({
      id: i.id, number: i.number, status: i.status, tenant: i.tenant, currency: i.currency,
      subtotalMinor: i.subtotalMinor.toString(), taxMinor: i.taxMinor.toString(), totalMinor: i.totalMinor.toString(),
      periodStart: i.periodStart.toISOString(), periodEnd: i.periodEnd.toISOString(), issuedAt: i.issuedAt?.toISOString() ?? null,
      dueAt: i.dueAt?.toISOString() ?? null, paidAt: i.paidAt?.toISOString() ?? null, providerRef: i.providerRef, createdAt: i.createdAt.toISOString(),
    }));
  }

  @Post("invoices")
  @RequirePermissions("platform.billing.manage")
  async createInvoice(@CurrentPrincipal() p: Principal, @Body({ schema: saasInvoiceCreateSchema }) body: z.infer<typeof saasInvoiceCreateSchema>) {
    return this.db.$transaction(async (tx) => {
      const s = await tx.subscription.findUnique({ where: { id: body.subscriptionId }, include: { plan: true } });
      if (!s) throw new AppException("NOT_FOUND", "Subscription not found.");
      const subtotal = body.subtotalMinor ?? s.plan.priceMinor;
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('saas_invoice_number_seq') AS n`;
      const number = `SINV-${new Date().getFullYear()}-${String(n).padStart(6, "0")}`;
      const now = new Date();
      const inv = await tx.saasInvoice.create({
        data: {
          tenantId: s.tenantId, subscriptionId: s.id, number, currency: s.plan.currency, subtotalMinor: subtotal, taxMinor: body.taxMinor, totalMinor: subtotal + body.taxMinor,
          periodStart: day(body.periodStart), periodEnd: day(body.periodEnd), dueAt: day(body.dueDate), status: body.issue ? "OPEN" : "DRAFT", issuedAt: body.issue ? now : null,
        },
      });
      await this.log(tx, p, s.tenantId, "saas_invoice.created", "saas_invoice", inv.id, { number, totalMinor: inv.totalMinor.toString(), currency: inv.currency, issued: body.issue });
      return { id: inv.id, number, status: inv.status, totalMinor: inv.totalMinor.toString(), currency: inv.currency };
    });
  }

  @Post("invoices/:id/actions")
  @RequirePermissions("platform.billing.manage")
  @HttpCode(HttpStatus.OK)
  async invoiceAction(@CurrentPrincipal() p: Principal, @Param("id", { schema: z.uuid() }) id: string, @Body({ schema: saasInvoiceActionSchema }) body: z.infer<typeof saasInvoiceActionSchema>) {
    return this.db.$transaction(async (tx) => {
      const inv = await tx.saasInvoice.findUnique({ where: { id } });
      if (!inv) throw new AppException("NOT_FOUND", "Invoice not found.");
      const to: SaasInvoiceStatus = body.action === "issue" ? "OPEN" : body.action === "pay" ? "PAID" : body.action === "void" ? "VOID" : "UNCOLLECTIBLE";
      if (!INVOICE_FLOW[inv.status].includes(to)) throw new AppException("CONFLICT", `A ${inv.status.toLowerCase()} invoice can’t become ${to.toLowerCase()}.`);
      // Conditional update: two concurrent actions can't both win.
      const r = await tx.saasInvoice.updateMany({
        where: { id, status: inv.status },
        data: {
          status: to,
          ...(to === "OPEN" ? { issuedAt: new Date() } : {}),
          ...(to === "PAID" && body.action === "pay" ? { paidAt: body.paidOn ? day(body.paidOn) : new Date(), providerRef: body.providerRef } : {}),
        },
      });
      if (!r.count) throw new AppException("CONFLICT", "The invoice changed meanwhile — reload and try again.");
      await this.log(tx, p, inv.tenantId, `saas_invoice.${body.action}`, "saas_invoice", id, {
        number: inv.number, from: inv.status, to, ...("reason" in body ? { reason: body.reason } : {}), ...("providerRef" in body ? { providerRef: body.providerRef } : {}),
      });
      return { id, number: inv.number, status: to };
    });
  }
}
