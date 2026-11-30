/** Phase 5 — fees, payments, receipts, reversals, gateway, reports (FR-061–069, FR-079–083, BR-008–012). */
import { createHmac, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { todayIso } from "../src/common/dates.js";
import { api, appRolePool, bearer, createApp, ensureTeacher, fixtures, login, ownerDb, PURE_TEACHER } from "./helpers.js";

let app: INestApplication;
let db: ReturnType<typeof ownerDb>;
let fx: Awaited<ReturnType<typeof fixtures>>;
let accountant: string;
let admin: string;
let owner: string;
let teacher: string;
let ctgOwner: string;
let student: { id: string };
let feeTypeId: string;
const today = todayIso();
const F = "/api/v1/tenant/finance";

const sign = (e: { merchantRef: string; providerTxnId: string; status: string; amountMinor: string; currency: string }) =>
  createHmac("sha256", process.env.GATEWAY_SANDBOX_SECRET!).update([e.merchantRef, e.providerTxnId, e.status, e.amountMinor, e.currency].join("|")).digest("hex");

async function account(token = accountant, id = student.id) {
  return (await api(app).get(`${F}/students/${id}/account`).set(bearer(token)).expect(200)).body;
}

/** A brand-new student with one invoice, so each scenario starts from known balances. */
let seq = 0;
async function freshStudentWithInvoice(amounts: string[], dueDate = "2026-12-10") {
  const st = await db.student.create({
    data: {
      tenantId: fx.a.id, institutionId: fx.dic.id, studentNo: `FIN-T-${Date.now()}-${++seq}`, fullName: `Finance Test Student ${seq}`,
      dateOfBirth: new Date("2012-01-01"), gender: "FEMALE", admissionDate: new Date("2026-01-01"),
    },
  });
  const res = await api(app)
    .post(`${F}/invoices`)
    .set(bearer(accountant))
    .send({ studentId: st.id, issueDate: "2026-11-15", dueDate, items: amounts.map((a, i) => ({ feeTypeId, description: `Line ${i + 1}`, amountMinor: a })) })
    .expect(201);
  return { studentId: st.id, invoice: res.body as { id: string; number: string } };
}

beforeAll(async () => {
  app = await createApp();
  db = ownerDb();
  fx = await fixtures(db);
  await ensureTeacher(db, PURE_TEACHER);
  [accountant, admin, owner, teacher, ctgOwner] = (await Promise.all(
    ["accounts@dhaka-ideal.test", "admin@dhaka-ideal.test", "principal@dhaka-ideal.test", PURE_TEACHER.email, "headmaster@ctg-model.test"].map(async (e) => (await login(app, e)).accessToken),
  )) as [string, string, string, string, string];
  feeTypeId = (await db.feeType.findFirstOrThrow({ where: { tenantId: fx.a.id, code: "TUITION" } })).id;
});
afterAll(async () => {
  await app.close();
  await db.$disconnect();
});

describe("fee configuration & invoicing (FR-061/062)", () => {
  it("creates fee types and class fee structures; teachers can’t", async () => {
    const ft = await api(app).post(`${F}/fee-types`).set(bearer(accountant)).send({ institutionId: fx.dic.id, code: "SPORTS", name: "Sports fee", category: "OTHER", frequency: "YEARLY" }).expect(201);
    expect(ft.body.code).toBe("SPORTS");
    await api(app).post(`${F}/fee-types`).set(bearer(teacher)).send({ institutionId: fx.dic.id, code: "X1", name: "X", category: "OTHER", frequency: "YEARLY" }).expect(403);
    const list = await api(app).get(`${F}/fee-structures`).set(bearer(accountant)).expect(200);
    expect(list.body.length).toBeGreaterThan(0);
    expect(typeof list.body[0].totalMinor).toBe("string"); // money is never a JS number
  });

  it("bulk generation previews, creates, and never double-bills the same period (BR-009)", async () => {
    const s = await db.feeStructure.findFirstOrThrow({ where: { tenantId: fx.a.id, class: { code: "C9" } }, include: { items: true } });
    const tuition = s.items.find((i) => i.label === "Monthly tuition")!;
    const body = { feeStructureId: s.id, itemIds: [tuition.id], period: "2026-12", issueDate: "2026-12-01", dueDate: "2026-12-10" };
    const preview = await api(app).post(`${F}/invoices/bulk`).set(bearer(accountant)).send({ ...body, dryRun: true }).expect(200);
    expect(preview.body.dryRun).toBe(true);
    expect(preview.body.toCreate).toBeGreaterThan(0);
    expect(await db.invoice.count({ where: { billingKey: `${s.id}:2026-12` } })).toBe(0);

    const run = await api(app).post(`${F}/invoices/bulk`).set(bearer(accountant)).send(body).expect(200);
    expect(run.body.created).toBe(preview.body.toCreate);
    expect(BigInt(run.body.totalMinor)).toBe(tuition.amountMinor * BigInt(run.body.created));
    const again = await api(app).post(`${F}/invoices/bulk`).set(bearer(accountant)).send(body).expect(200);
    expect(again.body.created).toBe(0);
    expect(again.body.skipped).toBe(preview.body.students);
    const invs = await db.invoice.findMany({ where: { billingKey: `${s.id}:2026-12` } });
    expect(new Set(invs.map((i) => i.number)).size).toBe(invs.length);
    expect(invs.every((i) => /^INV-2026-\d{6}$/.test(i.number) && i.subtotalMinor === tuition.amountMinor)).toBe(true);
  });

  it("manual invoices total their lines exactly in paisa", async () => {
    const { invoice } = await freshStudentWithInvoice(["100001", "250099"]);
    const inv = await api(app).get(`${F}/invoices/${invoice.id}`).set(bearer(accountant)).expect(200);
    expect(inv.body.subtotalMinor).toBe("350100");
    expect(inv.body.dueMinor).toBe("350100");
    expect(inv.body.status).toBe("ISSUED");
  });
});

describe("payments, idempotency & allocation (FR-064/065, BR-010)", () => {
  let target: Awaited<ReturnType<typeof freshStudentWithInvoice>>;
  beforeAll(async () => {
    target = await freshStudentWithInvoice(["300000", "200000"], "2026-12-05");
    student = { id: target.studentId };
  });

  it("replays the same request instead of charging twice, and rejects key reuse with a different body", async () => {
    const acct = await account();
    const due = BigInt(acct.totals.dueMinor);
    const body = { idempotencyKey: randomUUID(), studentId: student.id, method: "CASH", amountMinor: "50000", receivedOn: today };
    const first = await api(app).post(`${F}/payments`).set(bearer(accountant)).send(body).expect(201);
    const second = await api(app).post(`${F}/payments`).set(bearer(accountant)).send(body).expect(201);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.replayed).toBe(true);
    expect(await db.payment.count({ where: { idempotencyKey: body.idempotencyKey } })).toBe(1);
    await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ ...body, amountMinor: "60000" }).expect(409);
    expect(BigInt((await account()).totals.dueMinor)).toBe(due - 50_000n);
    expect(first.body.receipt.number).toMatch(/^RCT-2026-\d{6}$/);
    expect(first.body.receipt.verificationCode).toMatch(/^[A-Z0-9]{12}$/);
  });

  it("concurrent double-submits create exactly one payment", async () => {
    const body = { idempotencyKey: randomUUID(), studentId: student.id, method: "MOBILE_BANKING", reference: "BK8XK2P1", amountMinor: "10000", receivedOn: today };
    const results = await Promise.all([1, 2, 3].map(() => api(app).post(`${F}/payments`).set(bearer(accountant)).send(body)));
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await db.payment.count({ where: { idempotencyKey: body.idempotencyKey } })).toBe(1);
  });

  it("allocates oldest-due first, supports explicit allocation, and refuses overpayment", async () => {
    const acct = await account();
    const due = BigInt(acct.totals.dueMinor);
    await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), studentId: student.id, method: "CASH", amountMinor: (due + 1n).toString(), receivedOn: today }).expect(400);
    await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), studentId: student.id, method: "BANK_TRANSFER", amountMinor: "100", receivedOn: today }).expect(400); // reference required

    const inv = (await api(app).get(`${F}/invoices/${target.invoice.id}`).set(bearer(accountant)).expect(200)).body;
    const line2 = inv.items[1];
    const explicit = await api(app)
      .post(`${F}/payments`)
      .set(bearer(accountant))
      .send({ idempotencyKey: randomUUID(), studentId: student.id, method: "CASH", amountMinor: "20000", receivedOn: today, allocations: [{ invoiceItemId: line2.id, amountMinor: "20000" }] })
      .expect(201);
    expect(explicit.body.allocations).toHaveLength(1);
    expect(explicit.body.allocations[0].invoiceItemId).toBe(line2.id);
    const after = (await api(app).get(`${F}/invoices/${target.invoice.id}`).set(bearer(accountant)).expect(200)).body;
    expect(after.status).toBe("PARTIALLY_PAID");
    expect(BigInt(after.items[1].paidMinor)).toBe(BigInt(line2.paidMinor) + 20_000n);
  });

  it("pays an invoice in full and marks it PAID", async () => {
    const acct = await account();
    const due = BigInt(acct.totals.dueMinor);
    const res = await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), studentId: student.id, method: "CASH", amountMinor: due.toString(), receivedOn: today }).expect(201);
    expect(res.body.unallocatedMinor).toBe("0");
    const after = await account();
    expect(after.totals.dueMinor).toBe("0");
    expect(after.openInvoices).toHaveLength(0);
  });

  it("is enforced by the database: paid balances, amounts and deletes can’t be touched directly (BR-011)", async () => {
    const pool = appRolePool();
    const c = await pool.connect();
    const pay = await db.payment.findFirstOrThrow({ where: { studentId: student.id, status: "CONFIRMED" } });
    const item = await db.invoiceItem.findFirstOrThrow({ where: { invoice: { studentId: student.id } } });
    const attempt = async (sql: string, params: unknown[] = []) => {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [fx.a.id]);
      try {
        await c.query(sql, params);
        await c.query("COMMIT");
        return "ok";
      } catch (e) {
        await c.query("ROLLBACK");
        return (e as Error).message;
      }
    };
    try {
      expect(await attempt("UPDATE invoice_items SET paid_minor = 0 WHERE id = $1", [item.id])).toMatch(/maintained by the ledger/);
      expect(await attempt("UPDATE payments SET amount_minor = 1 WHERE id = $1", [pay.id])).toMatch(/immutable/);
      expect(await attempt("DELETE FROM payments WHERE id = $1", [pay.id])).toMatch(/permission denied/);
      expect(await attempt("DELETE FROM payment_allocations WHERE payment_id = $1", [pay.id])).toMatch(/permission denied/);
      expect(await attempt("UPDATE payment_allocations SET amount_minor = 1 WHERE payment_id = $1", [pay.id])).toMatch(/permission denied/); // no UPDATE grant at all
      expect(await attempt("UPDATE payments SET status = 'REVERSED' WHERE id = $1", [pay.id])).toMatch(/only through a reversal/);
    } finally {
      c.release();
      await pool.end();
    }
    // Even the schema owner can't delete financial history.
    await expect(db.payment.delete({ where: { id: pay.id } })).rejects.toThrow(/cannot be deleted/);
    // And the books still reconcile: cached paid == sum of allocations.
    const rows = await db.$queryRaw<{ ok: boolean }[]>`
      SELECT bool_and(i.paid_minor = COALESCE((SELECT sum(a.amount_minor) FROM payment_allocations a WHERE a.invoice_item_id = i.id), 0)) AS ok FROM invoice_items i`;
    expect(rows[0]!.ok).toBe(true);
  });
});

describe("reversals & refunds (FR-067, BR-011)", () => {
  it("reverses a payment with a reason, restores the due, and is idempotent", async () => {
    const { studentId } = await freshStudentWithInvoice(["80000"]);
    const pay = await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), studentId, method: "CHEQUE", reference: "CHQ-0042", amountMinor: "80000", receivedOn: today }).expect(201);
    expect((await account(accountant, studentId)).totals.dueMinor).toBe("0");

    await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(teacher)).send({ idempotencyKey: randomUUID(), type: "REVERSAL", reason: "Cheque dishonoured" }).expect(403);
    await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), type: "REVERSAL", reason: "short" }).expect(400);
    await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), type: "REFUND", reason: "Refund requested by guardian" }).expect(400); // refund ref required

    const key = randomUUID();
    const rev = await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: key, type: "REVERSAL", reason: "Cheque dishonoured by the bank" }).expect(200);
    expect(rev.body.status).toBe("REVERSED");
    expect(rev.body.reversals).toHaveLength(1);
    const replay = await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: key, type: "REVERSAL", reason: "Cheque dishonoured by the bank" }).expect(200);
    expect(replay.body.replayed).toBe(true);
    await api(app).post(`${F}/payments/${pay.body.id}/reverse`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), type: "REVERSAL", reason: "Trying a second time" }).expect(409);

    expect((await account(accountant, studentId)).totals.dueMinor).toBe("80000");
    const allocs = await db.paymentAllocation.findMany({ where: { paymentId: pay.body.id } });
    expect(allocs.reduce((s, a) => s + a.amountMinor, 0n)).toBe(0n);
    expect(allocs.some((a) => a.amountMinor < 0n && a.reversalId)).toBe(true);
    const audit = await db.auditLog.findFirst({ where: { action: "payment.reversed", targetId: pay.body.id } });
    expect(audit?.metadata).toMatchObject({ reason: "Cheque dishonoured by the bank", tier: 3 });
  });

  it("voids only unpaid invoices, with a reason", async () => {
    const { studentId, invoice } = await freshStudentWithInvoice(["5000"]);
    await api(app).post(`${F}/payments`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), studentId, method: "CASH", amountMinor: "1000", receivedOn: today }).expect(201);
    await api(app).post(`${F}/invoices/${invoice.id}/void`).set(bearer(accountant)).send({ reason: "Billed by mistake twice" }).expect(409);
    const other = await freshStudentWithInvoice(["7000"]);
    await api(app).post(`${F}/invoices/${other.invoice.id}/void`).set(bearer(accountant)).send({ reason: "short" }).expect(400);
    const v = await api(app).post(`${F}/invoices/${other.invoice.id}/void`).set(bearer(accountant)).send({ reason: "Billed by mistake twice" }).expect(200);
    expect(v.body.status).toBe("VOID");
    await api(app).post(`${F}/invoices/${other.invoice.id}/void`).set(bearer(accountant)).send({ reason: "Billed by mistake twice" }).expect(409);
  });
});

describe("concessions with separation of duties (FR-063)", () => {
  it("is requested with a reason and approved by a different person", async () => {
    const { invoice } = await freshStudentWithInvoice(["120000"]);
    const inv = (await api(app).get(`${F}/invoices/${invoice.id}`).set(bearer(accountant)).expect(200)).body;
    const itemId = inv.items[0].id;
    await api(app).post(`${F}/concessions`).set(bearer(accountant)).send({ invoiceItemId: itemId, type: "SCHOLARSHIP", amountMinor: "60000", reason: "no" }).expect(400);
    await api(app).post(`${F}/concessions`).set(bearer(accountant)).send({ invoiceItemId: itemId, type: "SCHOLARSHIP", amountMinor: "130000", reason: "Merit scholarship for top result" }).expect(400);
    const req = await api(app).post(`${F}/concessions`).set(bearer(accountant)).send({ invoiceItemId: itemId, type: "SCHOLARSHIP", amountMinor: "60000", reason: "Merit scholarship for top result" }).expect(201);

    // The accountant lacks concession.approve entirely.
    await api(app).post(`${F}/concessions/${req.body.id}/decision`).set(bearer(accountant)).send({ decision: "APPROVED", note: "ok" }).expect(403);
    // An approver can't approve their own request.
    const own = await api(app).post(`${F}/concessions`).set(bearer(admin)).send({ invoiceItemId: itemId, type: "DISCOUNT", amountMinor: "1000", reason: "Sibling discount per policy" }).expect(201);
    await api(app).post(`${F}/concessions/${own.body.id}/decision`).set(bearer(admin)).send({ decision: "APPROVED", note: "self" }).expect(403);

    const ok = await api(app).post(`${F}/concessions/${req.body.id}/decision`).set(bearer(admin)).send({ decision: "APPROVED", note: "Per scholarship committee" }).expect(200);
    expect(ok.body.status).toBe("APPROVED");
    await api(app).post(`${F}/concessions/${req.body.id}/decision`).set(bearer(admin)).send({ decision: "REJECTED", note: "changed mind" }).expect(409);
    const after = (await api(app).get(`${F}/invoices/${invoice.id}`).set(bearer(accountant)).expect(200)).body;
    expect(after.discountMinor).toBe("60000");
    expect(after.dueMinor).toBe("60000");
    const list = await api(app).get(`${F}/concessions?status=PENDING`).set(bearer(owner)).expect(200);
    expect(list.body.find((c: { id: string }) => c.id === own.body.id)?.canDecide).toBe(true);
  });
});

describe("receipts are verifiable and tamper-evident (FR-066)", () => {
  it("verifies publicly with masked data and detects tampering", async () => {
    const r = await db.receipt.findFirstOrThrow({ where: { tenantId: fx.a.id, payment: { status: "CONFIRMED" } }, include: { payment: true } });
    const ok = await api(app).get(`/api/v1/public/receipts/${r.verificationCode}`).expect(200);
    expect(ok.body).toMatchObject({ found: true, status: "VALID", receiptNumber: r.number, amountMinor: r.payment.amountMinor.toString() });
    const full = (await db.student.findUniqueOrThrow({ where: { id: r.payment.studentId } })).fullName;
    expect(ok.body.student.name).not.toBe(full);
    expect(JSON.stringify(ok.body)).not.toMatch(/studentId|tenantId|guardian|phone/);
    expect((await api(app).get("/api/v1/public/receipts/ZZZZZZZZZZZZ").expect(200)).body).toEqual({ found: false });

    // Simulate someone editing the amount behind the application's back.
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRaw`UPDATE payments SET amount_minor = amount_minor + 100 WHERE id = ${r.paymentId}::uuid`;
    });
    try {
      expect((await api(app).get(`/api/v1/public/receipts/${r.verificationCode}`).expect(200)).body.status).toBe("TAMPERED");
    } finally {
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
        await tx.$executeRaw`UPDATE payments SET amount_minor = amount_minor - 100 WHERE id = ${r.paymentId}::uuid`;
      });
    }
  });
});

describe("online gateway (adapter, BR-009)", () => {
  it("confirms only via a signed, server-verified webhook; replays are ignored", async () => {
    const { invoice } = await freshStudentWithInvoice(["45000"]);
    const init = await api(app).post(`${F}/payments/online`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), invoiceId: invoice.id, amountMinor: "45000", provider: "sandbox" }).expect(201);
    expect(init.body.status).toBe("PENDING");
    expect(init.body.redirectUrl).toContain(`/public/gateway/sandbox/checkout/${init.body.paymentId}`);
    const ref = init.body.paymentId as string;

    // A forged webhook (good signature, but the provider never saw this transaction) is refused.
    const forged = { merchantRef: ref, providerTxnId: "SBXFORGED0001", status: "SUCCESS", amountMinor: "45000", currency: "BDT" };
    await api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", sign(forged)).send(forged).expect(409);
    await api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", "0".repeat(64)).send(forged).expect(401);
    expect((await db.payment.findUniqueOrThrow({ where: { id: ref } })).status).toBe("PENDING");

    // Payer completes the hosted checkout → provider sends the webhook → we verify → redirect back.
    await api(app).get(`/api/v1/public/gateway/sandbox/checkout/${ref}`).expect(200).expect(/SANDBOX/);
    const done = await api(app).post(`/api/v1/public/gateway/sandbox/checkout/${ref}/pay`).expect(303);
    expect(done.headers.location).toContain(`/finance/payments/${ref}?gateway=return`);
    const pay = await db.payment.findUniqueOrThrow({ where: { id: ref }, include: { receipt: true, allocations: true } });
    expect(pay.status).toBe("CONFIRMED");
    expect(pay.receipt).not.toBeNull();
    expect(pay.allocations.reduce((s, a) => s + a.amountMinor, 0n)).toBe(45_000n);

    // The provider retries the same webhook: acknowledged, nothing credited twice.
    const replay = { merchantRef: ref, providerTxnId: pay.providerTxnId!, status: "SUCCESS", amountMinor: "45000", currency: "BDT" };
    const again = await api(app).post("/api/v1/public/gateway/sandbox/webhook").set("x-gateway-signature", sign(replay)).send(replay).expect(200);
    expect(again.body.status).toBe("duplicate");
    expect(await db.paymentAllocation.count({ where: { paymentId: ref } })).toBe(pay.allocations.length);
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe("PAID");
  });

  it("a declined checkout marks the payment FAILED and credits nothing", async () => {
    const { invoice } = await freshStudentWithInvoice(["30000"]);
    const init = await api(app).post(`${F}/payments/online`).set(bearer(accountant)).send({ idempotencyKey: randomUUID(), invoiceId: invoice.id, amountMinor: "30000", provider: "sandbox" }).expect(201);
    await api(app).post(`/api/v1/public/gateway/sandbox/checkout/${init.body.paymentId}/fail`).expect(303);
    const pay = await db.payment.findUniqueOrThrow({ where: { id: init.body.paymentId }, include: { allocations: true, receipt: true } });
    expect(pay.status).toBe("FAILED");
    expect(pay.allocations).toHaveLength(0);
    expect(pay.receipt).toBeNull();
  });
});

describe("tenant isolation for finance", () => {
  it("another tenant can’t see payments, invoices or ledgers", async () => {
    const pay = await db.payment.findFirstOrThrow({ where: { tenantId: fx.a.id } });
    const inv = await db.invoice.findFirstOrThrow({ where: { tenantId: fx.a.id } });
    await api(app).get(`${F}/payments/${pay.id}`).set(bearer(ctgOwner)).expect(404);
    await api(app).get(`${F}/invoices/${inv.id}`).set(bearer(ctgOwner)).expect(404);
    await api(app).get(`/api/v1/tenant/reports/student-ledger?studentId=${inv.studentId}`).set(bearer(ctgOwner)).expect(404);
    const list = await api(app).get(`${F}/payments?pageSize=100`).set(bearer(ctgOwner)).expect(200);
    expect(list.body.rows.every((r: { id: string }) => r.id !== pay.id)).toBe(true);
    const pool = appRolePool();
    try {
      const c = await pool.connect();
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.current_tenant_id', $1, true)", [fx.b.id]);
      const r = await c.query("SELECT count(*)::int AS n FROM payments WHERE tenant_id = $1", [fx.a.id]);
      await c.query("ROLLBACK");
      c.release();
      expect(r.rows[0].n).toBe(0);
    } finally {
      await pool.end();
    }
  });
});

describe("reports & dashboards (FR-079–083)", () => {
  it("outstanding dues equal the ledger, and the student ledger closes at the due amount", async () => {
    const res = await api(app).get("/api/v1/tenant/reports/outstanding-dues").set(bearer(accountant)).expect(200);
    const rows = await db.$queryRaw<{ due: bigint }[]>`
      SELECT COALESCE(sum(subtotal_minor - discount_minor - paid_minor), 0)::bigint AS due FROM invoices WHERE tenant_id = ${fx.a.id}::uuid AND status IN ('ISSUED', 'PARTIALLY_PAID')`;
    expect(BigInt(res.body.totals.due)).toBe(rows[0]!.due);

    const someone = res.body.rows[0];
    const ledger = await api(app).get(`/api/v1/tenant/reports/student-ledger?studentId=${someone.studentId}`).set(bearer(accountant)).expect(200);
    expect(ledger.body.totals.balance).toBe(someone.due);
  });

  it("daily collection nets reversals", async () => {
    const res = await api(app).get(`/api/v1/tenant/reports/daily-collection?from=2026-10-01&to=${today}`).set(bearer(accountant)).expect(200);
    const t = res.body.totals;
    expect(BigInt(t.net)).toBe(BigInt(t.gross) - BigInt(t.reversed));
    expect(BigInt(t.reversed)).toBeGreaterThan(0n);
  });

  it("exam tabulation lists ranked results for exam readers", async () => {
    const ec = await db.examClass.findFirstOrThrow({ where: { tenantId: fx.a.id, results: { some: {} } } });
    const res = await api(app).get(`/api/v1/tenant/reports/exam-tabulation?examClassId=${ec.id}`).set(bearer(owner)).expect(200);
    expect(res.body.rows.length).toBeGreaterThan(0);
    expect(res.body.columns.some((c: { key: string }) => c.key === "gpa")).toBe(true);
  });

  it("CSV exports are audited and formula-safe; teachers can’t read finance reports", async () => {
    const before = await db.auditLog.count({ where: { tenantId: fx.a.id, action: "report.exported" } });
    const res = await api(app).get("/api/v1/tenant/reports/outstanding-dues/export.csv").set(bearer(accountant)).expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="outstanding-dues-/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toMatch(/\r\nTOTAL,/);
    expect(await db.auditLog.count({ where: { tenantId: fx.a.id, action: "report.exported" } })).toBe(before + 1);

    await api(app).post("/api/v1/tenant/reports/export-audit").set(bearer(accountant)).send({ report: "daily-collection", format: "pdf", filters: { from: today }, rows: 3 }).expect(200);
    const last = await db.auditLog.findFirstOrThrow({ where: { tenantId: fx.a.id, action: "report.exported" }, orderBy: { occurredAt: "desc" } });
    expect(last.metadata).toMatchObject({ report: "daily-collection", format: "pdf", rows: 3 });

    await api(app).get("/api/v1/tenant/reports/outstanding-dues").set(bearer(teacher)).expect(403);
    await api(app).get("/api/v1/tenant/reports/outstanding-dues/export.csv").set(bearer(teacher)).expect(403);
  });

  it("dashboards are role-scoped", async () => {
    const acc = await api(app).get("/api/v1/tenant/dashboard").set(bearer(accountant)).expect(200);
    expect(acc.body.finance).not.toBeNull();
    expect(acc.body.finance.series).toHaveLength(14);
    expect(acc.body.attendance).toBeNull();
    const t = await api(app).get("/api/v1/tenant/dashboard").set(bearer(teacher)).expect(200);
    expect(t.body.finance).toBeNull();
    expect(t.body.attendance.scope).toBe("my-sections");
    const ad = await api(app).get("/api/v1/tenant/dashboard").set(bearer(admin)).expect(200);
    expect(ad.body.approvals.pendingConcessions).toBeGreaterThanOrEqual(0);
    expect(ad.body.enrollment.active).toBeGreaterThan(0);
  });
});
