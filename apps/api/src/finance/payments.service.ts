import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  allocateFifo,
  minorToDecimalString,
  type initiateOnlinePaymentSchema,
  type RecordPaymentInput,
  type reversePaymentSchema,
} from "@shikkhadesk/shared";
import type { z } from "zod";
import { AuditService } from "../audit/audit.service.js";
import { can } from "../authz/access-policy.js";
import type { Principal } from "../authz/principal.js";
import { AppException } from "../common/app-exception.js";
import { nextNumber } from "../common/counters.js";
import { fromDate, toDate, todayIso } from "../common/dates.js";
import { serialize } from "../common/serialize.js";
import { ENV, type Env } from "../config/env.js";
import type { AppTx, ControlPrismaClient } from "../database/prisma.factory.js";
import { TenantDb } from "../database/tenant-db.service.js";
import { CONTROL_DB } from "../database/tokens.js";
import type { PaymentMethod, PaymentStatus, Prisma } from "../generated/prisma/client.js";
import { NotificationsService } from "../communication/notifications.service.js";
import { DocumentsService } from "../pdf/documents.service.js";
import type { PdfLang, ReceiptDoc } from "../pdf/templates.js";
import { assertStudentFinance, formatDocNo, paymentScopeWhere } from "./finance-access.js";
import { PAYMENT_GATEWAYS, type PaymentGateway, type WebhookEvent } from "./gateway/payment-gateway.js";
import { maskName, newVerificationCode, receiptSignatureValid, signReceipt } from "./receipt-signing.js";

type ReverseInput = z.infer<typeof reversePaymentSchema>;
type OnlineInput = z.infer<typeof initiateOnlinePaymentSchema>;

/** Stable fingerprint of a request body (BigInt-safe, key-order-independent). */
export function requestHash(body: Record<string, unknown>) {
  const norm = (v: unknown): unknown =>
    typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(norm) : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])]))
      : v ?? null;
  return createHash("sha256").update(JSON.stringify(norm(body))).digest("hex");
}

const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "P2002" ||
  (e as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } })?.meta?.driverAdapterError?.cause?.originalCode === "23505";

const due = (i: { amountMinor: bigint; discountMinor: bigint; paidMinor: bigint }) => i.amountMinor - i.discountMinor - i.paidMinor;

/** FR-064 – FR-069 / BR-009 – BR-011. */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger("Payments");
  private readonly gateways: Map<string, PaymentGateway>;

  constructor(
    private readonly db: TenantDb,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
    @Inject(CONTROL_DB) private readonly control: ControlPrismaClient,
    @Inject(PAYMENT_GATEWAYS) gateways: PaymentGateway[],
    private readonly notifications: NotificationsService,
    private readonly documents: DocumentsService,
  ) {
    this.gateways = new Map(gateways.map((g) => [g.provider, g]));
  }

  gateway(provider: string) {
    const g = this.gateways.get(provider);
    if (!g) throw new AppException("NOT_FOUND", "Unknown payment provider.");
    return g;
  }

  // ── Shared helpers ───────────────────────────────────────────────────────────
  /** Serialises concurrent collections for one student (FIFO must see committed balances). */
  private async lockStudent(tx: AppTx, studentId: string) {
    await tx.$queryRaw`SELECT 1 FROM students WHERE id = ${studentId}::uuid FOR NO KEY UPDATE`;
  }

  private async openItems(tx: AppTx, studentId: string) {
    const items = await tx.invoiceItem.findMany({
      where: { invoice: { studentId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } } },
      select: { id: true, invoiceId: true, amountMinor: true, discountMinor: true, paidMinor: true, createdAt: true, invoice: { select: { dueDate: true } } },
    });
    return items.map((i) => ({ id: i.id, invoiceId: i.invoiceId, outstanding: due(i), dueDate: fromDate(i.invoice.dueDate)!, createdAt: i.createdAt.toISOString() }));
  }

  private async issueReceipt(tx: AppTx, tenantId: string, payment: { id: string; number: string; amountMinor: bigint; receivedOn: Date }, issuedById: string | null) {
    const year = payment.receivedOn.getUTCFullYear();
    const number = formatDocNo("RCT", year, await nextNumber(tx, `receipt:${year}`));
    const verificationCode = newVerificationCode();
    const signature = signReceipt(this.env.RECEIPT_SIGNING_SECRET, {
      tenantId, receiptNumber: number, paymentNumber: payment.number, amountMinor: payment.amountMinor, receivedOn: fromDate(payment.receivedOn)!, verificationCode,
    });
    return tx.receipt.create({ data: { tenantId, paymentId: payment.id, number, verificationCode, signature, issuedById } });
  }

  private async nextPaymentNumber(tx: AppTx, receivedOn: string) {
    const year = Number(receivedOn.slice(0, 4));
    return formatDocNo("PAY", year, await nextNumber(tx, `payment:${year}`));
  }

  // ── Counter payments (cash / bank / mobile banking / cheque) ─────────────────
  async record(p: Principal, input: RecordPaymentInput) {
    const { idempotencyKey, ...body } = input;
    const hash = requestHash(body);
    try {
      return await this.recordOnce(p, input, hash);
    } catch (e) {
      // Two identical submissions raced: the loser replays the winner's result.
      if (isUniqueViolation(e)) {
        const replay = await this.replay(p, idempotencyKey, hash);
        if (replay) return replay;
      }
      throw e;
    }
  }

  private async replay(p: Principal, idempotencyKey: string, hash: string) {
    const existing = await this.db.run((tx) => tx.payment.findUnique({ where: { tenantId_idempotencyKey: { tenantId: p.tenant!.tenantId, idempotencyKey } }, select: { id: true, requestHash: true } }));
    if (!existing) return null;
    if (existing.requestHash !== hash) throw new AppException("CONFLICT", "This idempotency key was already used for a different payment.");
    return { replayed: true, ...((await this.get(p, existing.id)) as object) };
  }

  private async recordOnce(p: Principal, input: RecordPaymentInput, hash: string) {
    const replay = await this.replay(p, input.idempotencyKey, hash);
    if (replay) return replay;
    const tenantId = p.tenant!.tenantId;
    if (input.receivedOn > todayIso()) throw new AppException("VALIDATION_FAILED", "A payment can’t be received in the future.");

    const id = await this.db.run(async (tx) => {
      const st = await tx.student.findUnique({ where: { id: input.studentId }, select: { id: true, institutionId: true } });
      if (!st) throw new AppException("NOT_FOUND", "Student not found.");
      await assertStudentFinance(tx, p, "payment.record", st);
      await this.lockStudent(tx, st.id);
      const items = await this.openItems(tx, st.id);
      const byId = new Map(items.map((i) => [i.id, i]));

      let allocations: { itemId: string; amount: bigint }[];
      if (input.allocations?.length) {
        const seen = new Set<string>();
        for (const a of input.allocations) {
          const it = byId.get(a.invoiceItemId);
          if (!it || seen.has(a.invoiceItemId)) throw new AppException("VALIDATION_FAILED", "An allocation targets a fee line that isn’t open for this student.");
          if (a.amountMinor > it.outstanding) throw new AppException("VALIDATION_FAILED", "An allocation is more than what is due on that fee line.");
          seen.add(a.invoiceItemId);
        }
        const sum = input.allocations.reduce((s, a) => s + a.amountMinor, 0n);
        if (sum !== input.amountMinor) throw new AppException("VALIDATION_FAILED", "Allocations must add up to the payment amount.");
        allocations = input.allocations.map((a) => ({ itemId: a.invoiceItemId, amount: a.amountMinor }));
      } else {
        const fifo = allocateFifo(input.amountMinor, items);
        // No silent advance credit at the counter: collect what is due, nothing more.
        if (fifo.unallocated > 0n) throw new AppException("VALIDATION_FAILED", "The amount is more than the student’s total due.");
        allocations = fifo.allocations;
      }

      const payment = await tx.payment.create({
        data: {
          tenantId, institutionId: st.institutionId, studentId: st.id, number: await this.nextPaymentNumber(tx, input.receivedOn),
          method: input.method, status: "CONFIRMED", amountMinor: input.amountMinor, receivedOn: toDate(input.receivedOn),
          reference: input.reference ?? null, payerName: input.payerName ?? null, note: input.note ?? null,
          idempotencyKey: input.idempotencyKey, requestHash: hash, recordedById: p.userId, confirmedAt: new Date(),
        },
      });
      for (const a of allocations) {
        await tx.paymentAllocation.create({ data: { tenantId, paymentId: payment.id, invoiceId: byId.get(a.itemId)!.invoiceId, invoiceItemId: a.itemId, amountMinor: a.amount } });
      }
      const receipt = await this.issueReceipt(tx, tenantId, payment, p.userId);
      const portal = await this.notifications.portalUsersFor(tx, [st.id]);
      await this.notifications.notify(tx, tenantId, [...portal.students, ...portal.guardians], {
        kind: "payment", title: `Payment received: ৳${minorToDecimalString(input.amountMinor)}`, body: `Receipt ${receipt.number}`, link: `/portal/receipts/${payment.id}`,
      });
      await this.audit.inTenant(tx, {
        tenantId, action: "payment.recorded", targetType: "payment", targetId: payment.id,
        metadata: { number: payment.number, receipt: receipt.number, method: input.method, amountMinor: input.amountMinor.toString(), allocations: allocations.length },
      });
      return payment.id;
    });
    return this.get(p, id);
  }

  // ── Reversal / refund (BR-011) ───────────────────────────────────────────────
  async reverse(p: Principal, paymentId: string, input: ReverseInput) {
    const tenantId = p.tenant!.tenantId;
    if (input.type === "REFUND" && !input.refundReference) throw new AppException("VALIDATION_FAILED", "A refund needs the refund transaction reference.");
    const existing = await this.db.run((tx) => tx.paymentReversal.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } } }));
    if (existing) {
      if (existing.paymentId !== paymentId) throw new AppException("CONFLICT", "This idempotency key was already used for another reversal.");
      return { replayed: true, ...((await this.get(p, paymentId)) as object) };
    }
    try {
      await this.db.run(async (tx) => {
        const pay = await tx.payment.findUnique({ where: { id: paymentId }, include: { student: { select: { id: true, institutionId: true } } } });
        if (!pay) throw new AppException("NOT_FOUND", "Payment not found.");
        await assertStudentFinance(tx, p, "payment.reverse", pay.student);
        await tx.$queryRaw`SELECT 1 FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
        const fresh = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { status: true } });
        if (fresh.status !== "CONFIRMED") throw new AppException("CONFLICT", fresh.status === "REVERSED" ? "This payment has already been reversed." : "Only confirmed payments can be reversed.");

        const reversal = await tx.paymentReversal.create({
          data: {
            tenantId, paymentId, type: input.type, amountMinor: pay.amountMinor, reason: input.reason, refundReference: input.refundReference ?? null,
            idempotencyKey: input.idempotencyKey, reversedById: p.userId, reversedOn: toDate(todayIso()),
          },
        });
        const net = await tx.paymentAllocation.groupBy({ by: ["invoiceId", "invoiceItemId"], where: { paymentId }, _sum: { amountMinor: true } });
        for (const n of net) {
          const amt = n._sum.amountMinor ?? 0n;
          if (amt > 0n) await tx.paymentAllocation.create({ data: { tenantId, paymentId, invoiceId: n.invoiceId, invoiceItemId: n.invoiceItemId, amountMinor: -amt, reversalId: reversal.id } });
        }
        await tx.payment.update({ where: { id: paymentId }, data: { status: "REVERSED" } });
        await this.audit.inTenant(tx, {
          tenantId, action: input.type === "REFUND" ? "payment.refunded" : "payment.reversed", targetType: "payment", targetId: paymentId,
          metadata: { number: pay.number, amountMinor: pay.amountMinor.toString(), reason: input.reason, refundReference: input.refundReference ?? null, tier: 3 },
        });
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        const again = await this.db.run((tx) => tx.paymentReversal.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } } }));
        if (again?.paymentId === paymentId) return { replayed: true, ...((await this.get(p, paymentId)) as object) };
      }
      throw e;
    }
    return this.get(p, paymentId);
  }

  // ── Online gateway (adapter pattern) ─────────────────────────────────────────
  /** Staff-initiated online payment (finance scope). */
  async initiateOnline(p: Principal, input: OnlineInput) {
    return this.startOnline(p, input, (tx, inv) => assertStudentFinance(tx, p, "payment.record", inv.student), (id) => `${this.env.PUBLIC_APP_URL}/finance/payments/${id}?gateway=return`);
  }

  /** Is the sandbox gateway (hosted test checkout) allowed in this environment? */
  get sandboxEnabled() {
    return this.env.PAYMENT_SANDBOX_ENABLED ?? this.env.NODE_ENV !== "production";
  }

  /**
   * FR-064 / FR-069 — create a PENDING payment and a gateway checkout. Idempotent (BR-010): the
   * same idempotency key + body returns the same payment; a different body is refused. The
   * payment stays PENDING whatever the browser does — only the signed, verified webhook
   * (handleWebhook) confirms it (BR-009).
   */
  async startOnline(
    p: Principal,
    input: { idempotencyKey: string; invoiceId: string; amountMinor?: bigint; provider: string },
    access: (tx: AppTx, inv: { studentId: string; student: { id: string; institutionId: string } }) => Promise<unknown>,
    returnUrl: (paymentId: string) => string,
  ) {
    const tenantId = p.tenant!.tenantId;
    if (input.provider === "sandbox" && !this.sandboxEnabled) throw new AppException("NOT_FOUND", "This payment method isn’t available.");
    const g = this.gateway(input.provider);
    const { idempotencyKey, ...body } = input;
    const hash = requestHash(body);
    const prior = await this.db.run((tx) => tx.payment.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey } } }));
    if (prior && prior.requestHash !== hash) throw new AppException("CONFLICT", "This idempotency key was already used for a different payment.");

    const payment =
      prior ??
      (await this.db.run(async (tx) => {
        const inv = await tx.invoice.findUnique({ where: { id: input.invoiceId }, include: { student: { select: { id: true, institutionId: true } } } });
        if (!inv) throw new AppException("NOT_FOUND", "Invoice not found.");
        await access(tx, inv);
        if (inv.status === "VOID" || inv.status === "PAID") throw new AppException("CONFLICT", "This invoice has nothing left to pay.");
        const due = inv.subtotalMinor - inv.discountMinor - inv.paidMinor;
        const amount = input.amountMinor ?? due;
        if (amount <= 0n || amount > due) throw new AppException("VALIDATION_FAILED", "The amount is more than what is due on this invoice.");
        const today = todayIso();
        const row = await tx.payment.create({
          data: {
            tenantId, institutionId: inv.institutionId, studentId: inv.studentId, number: await this.nextPaymentNumber(tx, today),
            method: "ONLINE_GATEWAY", provider: g.provider, status: "PENDING", amountMinor: amount, receivedOn: toDate(today),
            idempotencyKey, requestHash: hash, recordedById: p.userId, targetInvoiceId: inv.id, note: `Online payment for ${inv.number}`,
          },
        });
        await this.audit.inTenant(tx, { tenantId, action: "payment.online_initiated", targetType: "payment", targetId: row.id, metadata: { number: row.number, provider: g.provider, amountMinor: row.amountMinor.toString(), invoice: inv.number } });
        return row;
      }));
    if (payment.status !== "PENDING") return { paymentId: payment.id, status: payment.status, redirectUrl: null };
    const session = await g.createCheckout({
      merchantRef: payment.id, amountMinor: payment.amountMinor, currency: payment.currency, description: payment.number,
      returnUrl: returnUrl(payment.id),
    });
    return { paymentId: payment.id, status: payment.status, redirectUrl: session.redirectUrl };
  }

  /**
   * BR-009: confirmation happens ONLY here — signed webhook + server-side verification.
   * Idempotent: a repeated webhook for the same transaction is acknowledged and ignored.
   */
  async handleWebhook(provider: string, event: WebhookEvent, signature: string | undefined) {
    const g = this.gateway(provider);
    if (!g.verifyWebhookSignature(event, signature)) {
      await this.audit.control({ tenantId: null, action: "gateway.webhook_rejected", actorType: "SYSTEM", metadata: { provider, reason: "bad_signature", merchantRef: event.merchantRef } });
      throw new AppException("UNAUTHENTICATED", "Invalid webhook signature.");
    }
    // Tenant is resolved from OUR record of the merchant reference, never from the payload.
    const ref = await this.control.payment.findUnique({ where: { id: event.merchantRef }, select: { tenantId: true } });
    if (!ref) throw new AppException("NOT_FOUND", "Unknown merchant reference.");
    const verified = await g.verifyTransaction(event.providerTxnId);
    if (
      !verified || verified.merchantRef !== event.merchantRef || verified.status !== event.status ||
      verified.amountMinor !== event.amountMinor || verified.currency !== event.currency
    ) {
      await this.audit.control({ tenantId: ref.tenantId, action: "gateway.webhook_rejected", actorType: "SYSTEM", targetType: "payment", targetId: event.merchantRef, metadata: { provider, reason: "verification_mismatch" } });
      throw new AppException("CONFLICT", "The transaction could not be verified with the provider.");
    }

    return this.db.runAsSystem(ref.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM payments WHERE id = ${event.merchantRef}::uuid FOR UPDATE`;
      const pay = await tx.payment.findUniqueOrThrow({ where: { id: event.merchantRef } });
      if (pay.provider !== provider) throw new AppException("CONFLICT", "Provider mismatch.");
      if (pay.status !== "PENDING") {
        const duplicate = pay.providerTxnId === event.providerTxnId || pay.status === "FAILED";
        return { status: duplicate ? "duplicate" : "ignored", paymentStatus: pay.status };
      }
      if (event.status === "FAILED") {
        await tx.payment.update({ where: { id: pay.id }, data: { status: "FAILED", providerTxnId: event.providerTxnId } });
        await this.audit.inTenant(tx, { tenantId: ref.tenantId, action: "payment.gateway_failed", actorType: "SYSTEM", targetType: "payment", targetId: pay.id, metadata: { provider, providerTxnId: event.providerTxnId } });
        return { status: "processed", paymentStatus: "FAILED" };
      }
      if (event.amountMinor !== pay.amountMinor || event.currency !== pay.currency) {
        await this.audit.inTenant(tx, { tenantId: ref.tenantId, action: "payment.gateway_amount_mismatch", actorType: "SYSTEM", targetType: "payment", targetId: pay.id, metadata: { expected: pay.amountMinor.toString(), got: event.amountMinor.toString() } });
        throw new AppException("CONFLICT", "Paid amount does not match the payment request.");
      }

      await this.lockStudent(tx, pay.studentId);
      await tx.payment.update({ where: { id: pay.id }, data: { status: "CONFIRMED", providerTxnId: event.providerTxnId, confirmedAt: new Date() } });
      // Target invoice first, then any other dues oldest-first; anything left is flagged as unallocated credit.
      const items = await this.openItems(tx, pay.studentId);
      const target = items.filter((i) => i.invoiceId === pay.targetInvoiceId);
      const first = allocateFifo(pay.amountMinor, target);
      const rest = allocateFifo(first.unallocated, items.filter((i) => i.invoiceId !== pay.targetInvoiceId));
      const invoiceOf = new Map(items.map((i) => [i.id, i.invoiceId]));
      for (const a of [...first.allocations, ...rest.allocations]) {
        await tx.paymentAllocation.create({ data: { tenantId: ref.tenantId, paymentId: pay.id, invoiceId: invoiceOf.get(a.itemId)!, invoiceItemId: a.itemId, amountMinor: a.amount } });
      }
      const receipt = await this.issueReceipt(tx, ref.tenantId, pay, null);
      await this.audit.inTenant(tx, {
        tenantId: ref.tenantId, action: "payment.gateway_confirmed", actorType: "SYSTEM", targetType: "payment", targetId: pay.id,
        metadata: { provider, providerTxnId: event.providerTxnId, receipt: receipt.number, amountMinor: pay.amountMinor.toString(), unallocatedMinor: rest.unallocated.toString() },
      });
      if (rest.unallocated > 0n) this.log.warn(`Gateway payment ${pay.number} has ${rest.unallocated} paisa unallocated — refund or apply manually`);
      return { status: "processed", paymentStatus: "CONFIRMED" };
    });
  }

  // ── Reads ────────────────────────────────────────────────────────────────────
  async studentAccount(p: Principal, studentId: string) {
    return this.db.run(async (tx) => {
      const st = await tx.student.findUnique({
        where: { id: studentId },
        select: {
          id: true, studentNo: true, fullName: true, fullNameBn: true, institutionId: true, status: true,
          enrollments: { where: { status: "ACTIVE" }, select: { rollNo: true, class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } } },
        },
      });
      if (!st) throw new AppException("NOT_FOUND", "Student not found.");
      await assertStudentFinance(tx, p, "finance.read", st);
      const invoices = await tx.invoice.findMany({
        where: { studentId, status: { not: "VOID" } },
        orderBy: [{ dueDate: "asc" }, { number: "asc" }],
        include: { items: { orderBy: { sortOrder: "asc" }, include: { feeType: { select: { code: true, name: true, nameBn: true } } } } },
      });
      const payments = await tx.payment.findMany({ where: { studentId }, orderBy: { createdAt: "desc" }, take: 10, include: { receipt: { select: { number: true } } } });
      const totals = invoices.reduce(
        (t, i) => ({ billed: t.billed + i.subtotalMinor, discount: t.discount + i.discountMinor, paid: t.paid + i.paidMinor }),
        { billed: 0n, discount: 0n, paid: 0n },
      );
      return serialize({
        student: { ...st, enrollment: st.enrollments[0] ?? null, enrollments: undefined },
        totals: { billedMinor: totals.billed, discountMinor: totals.discount, paidMinor: totals.paid, dueMinor: totals.billed - totals.discount - totals.paid },
        openInvoices: invoices
          .filter((i) => i.status !== "PAID")
          .map((i) => ({ ...i, dueMinor: i.subtotalMinor - i.discountMinor - i.paidMinor, items: i.items.map((it) => ({ ...it, outstandingMinor: due(it) })) })),
        paidInvoices: invoices.filter((i) => i.status === "PAID").map((i) => ({ id: i.id, number: i.number, issueDate: i.issueDate, subtotalMinor: i.subtotalMinor, discountMinor: i.discountMinor, paidMinor: i.paidMinor })),
        recentPayments: payments,
      });
    });
  }

  async list(p: Principal, q: { from?: string; to?: string; method?: PaymentMethod; status?: PaymentStatus; studentId?: string; q?: string; page: number; pageSize: number }) {
    return this.db.run(async (tx) => {
      const where: Prisma.PaymentWhereInput = {
        AND: [
          paymentScopeWhere(p, "finance.read"),
          q.studentId ? { studentId: q.studentId } : {},
          q.method ? { method: q.method } : {},
          q.status ? { status: q.status } : {},
          q.from || q.to ? { receivedOn: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) } } : {},
          q.q ? { OR: [{ number: { contains: q.q, mode: "insensitive" } }, { reference: { contains: q.q, mode: "insensitive" } }, { student: { fullName: { contains: q.q, mode: "insensitive" } } }, { student: { studentNo: { contains: q.q, mode: "insensitive" } } }] } : {},
        ],
      };
      const total = await tx.payment.count({ where });
      const sum = await tx.payment.aggregate({ where: { AND: [where, { status: "CONFIRMED" }] }, _sum: { amountMinor: true } });
      const rows = await tx.payment.findMany({
        where, orderBy: [{ receivedOn: "desc" }, { number: "desc" }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { student: { select: { id: true, studentNo: true, fullName: true, fullNameBn: true } }, receipt: { select: { number: true } } },
      });
      return serialize({ total, page: q.page, pageSize: q.pageSize, confirmedTotalMinor: sum._sum.amountMinor ?? 0n, rows });
    });
  }

  async get(p: Principal, id: string) {
    return this.db.run(async (tx) => {
      const owner = await tx.payment.findUnique({ where: { id }, select: { student: { select: { id: true, institutionId: true } } } });
      if (!owner) throw new AppException("NOT_FOUND", "Payment not found.");
      await assertStudentFinance(tx, p, "finance.read", owner.student);
      return this.detail(tx, id, (institutionId) => can(p, "payment.reverse", { institutionId }));
    });
  }

  /** FR-066 money receipt as a server-rendered PDF (staff, finance scope). */
  async receiptPdf(p: Principal, id: string, lang: PdfLang) {
    const doc = await this.db.run(async (tx) => {
      const owner = await tx.payment.findUnique({ where: { id }, select: { student: { select: { id: true, institutionId: true } } } });
      if (!owner) throw new AppException("NOT_FOUND", "Payment not found.");
      await assertStudentFinance(tx, p, "finance.read", owner.student);
      return this.receiptDocument(tx, id, "staff");
    });
    return this.renderReceipt(doc, lang);
  }

  /**
   * Data + logo for a receipt PDF, and the audit record of its generation. NO authorisation
   * here — callers check access first (staff scope above, linked-student check in the portal).
   */
  async receiptDocument(tx: AppTx, id: string, channel: "staff" | "portal") {
    const d = (await this.detail(tx, id)) as unknown as ReceiptDoc & { id: string; tenantId: string; institution: { logoFileId: string | null } };
    if (!d.receipt || !["CONFIRMED", "REVERSED"].includes(d.status)) throw new AppException("NOT_FOUND", "Receipt not found.");
    await this.audit.inTenant(tx, {
      tenantId: d.tenantId, action: "document.generated", targetType: "payment", targetId: id,
      metadata: { document: "receipt", format: "pdf", channel, receipt: d.receipt.number },
    });
    return { doc: d, logo: await this.documents.logo(tx, d.institution.logoFileId) };
  }

  async renderReceipt(r: { doc: ReceiptDoc; logo: string | null }, lang: PdfLang) {
    return { pdf: await this.documents.receipt(r.doc, lang, r.logo), fileName: `receipt-${r.doc.receipt?.number ?? r.doc.number}.pdf` };
  }

  /**
   * Receipt-shaped payment detail. NO authorisation here — callers check access first
   * (staff scope in `get`, linked-student check in the portals).
   */
  async detail(tx: AppTx, id: string, canReverse: (institutionId: string) => boolean = () => false) {
    const pay = await tx.payment.findUnique({
      where: { id },
      include: {
        student: {
          select: {
            id: true, studentNo: true, fullName: true, fullNameBn: true, institutionId: true,
            enrollments: { where: { status: "ACTIVE" }, select: { rollNo: true, class: { select: { name: true, nameBn: true } }, section: { select: { name: true } } } },
          },
        },
        institution: { select: { id: true, name: true, nameBn: true, addressLine: true, phone: true, email: true, eiin: true, logoFileId: true } },
        allocations: {
          orderBy: { createdAt: "asc" },
          include: { invoice: { select: { id: true, number: true } }, invoiceItem: { select: { description: true, feeType: { select: { name: true, nameBn: true } } } } },
        },
        receipt: true,
        reversals: true,
        targetInvoice: { select: { id: true, number: true } },
      },
    });
    if (!pay) throw new AppException("NOT_FOUND", "Payment not found.");
    const userIds = [pay.recordedById, ...pay.reversals.map((r) => r.reversedById)].filter((x): x is string => !!x);
    const users = await tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    const allocated = pay.allocations.reduce((s, a) => s + a.amountMinor, 0n);
    const { requestHash: _h, idempotencyKey: _k, ...safe } = pay;
    return serialize({
      ...safe,
      student: { ...pay.student, enrollment: pay.student.enrollments[0] ?? null, enrollments: undefined },
      recordedByName: pay.recordedById ? (name.get(pay.recordedById) ?? null) : null,
      reversals: pay.reversals.map((r) => ({ ...r, reversedByName: name.get(r.reversedById) ?? null, idempotencyKey: undefined })),
      receipt: pay.receipt ? { ...pay.receipt, signature: undefined, verifyUrl: `${this.env.PUBLIC_APP_URL}/verify/${pay.receipt.verificationCode}` } : null,
      unallocatedMinor: pay.status === "CONFIRMED" ? pay.amountMinor - allocated : 0n,
      can: { reverse: pay.status === "CONFIRMED" && canReverse(pay.institutionId) },
    });
  }

  /** Public, unauthenticated: minimal facts + tamper check. Resolves the tenant from the code. */
  async verifyReceipt(code: string) {
    const r = await this.control.receipt.findUnique({
      where: { verificationCode: code.toUpperCase() },
      select: {
        tenantId: true, number: true, verificationCode: true, signature: true, issuedAt: true,
        payment: { select: { number: true, amountMinor: true, receivedOn: true, status: true, method: true, institutionId: true, studentId: true } },
      },
    });
    if (!r) return { found: false as const };
    const [inst, student, tenant] = await Promise.all([
      this.control.institution.findUnique({ where: { id: r.payment.institutionId }, select: { name: true, nameBn: true } }),
      this.control.student.findUnique({ where: { id: r.payment.studentId }, select: { fullName: true, studentNo: true } }),
      this.control.tenant.findUnique({ where: { id: r.tenantId }, select: { name: true } }),
    ]);
    const intact = receiptSignatureValid(
      this.env.RECEIPT_SIGNING_SECRET,
      { tenantId: r.tenantId, receiptNumber: r.number, paymentNumber: r.payment.number, amountMinor: r.payment.amountMinor, receivedOn: fromDate(r.payment.receivedOn)!, verificationCode: r.verificationCode },
      r.signature,
    );
    return serialize({
      found: true,
      status: !intact ? "TAMPERED" : r.payment.status === "REVERSED" ? "REVERSED" : "VALID",
      receiptNumber: r.number,
      paymentNumber: r.payment.number,
      amountMinor: r.payment.amountMinor,
      receivedOn: fromDate(r.payment.receivedOn),
      method: r.payment.method,
      issuedAt: r.issuedAt,
      institution: inst ? { name: inst.name, nameBn: inst.nameBn } : null,
      organisation: tenant?.name ?? null,
      student: student ? { name: maskName(student.fullName), studentNo: `${student.studentNo.slice(0, 4)}…${student.studentNo.slice(-3)}` } : null,
    });
  }
}
