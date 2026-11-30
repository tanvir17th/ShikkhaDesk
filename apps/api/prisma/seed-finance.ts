/**
 * Phase 5 seed layer: fee types, fee structures per class, three months of tuition
 * invoices, realistic part/late payments with signed receipts, one reversal, and
 * concessions (one approved, one awaiting approval). Amounts are BigInt paisa.
 */
import { createHash, randomUUID } from "node:crypto";
import type { ControlPrismaClient } from "../src/database/prisma.factory.js";
import { newVerificationCode, signReceipt } from "../src/finance/receipt-signing.js";

type Tx = Parameters<Parameters<ControlPrismaClient["$transaction"]>[0]>[0];
type Method = "CASH" | "BANK_TRANSFER" | "MOBILE_BANKING" | "CHEQUE";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const tk = (taka: number) => BigInt(taka) * 100n;
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}

const FEE_TYPES = [
  { code: "TUITION", name: "Tuition fee", nameBn: "বেতন", category: "TUITION", frequency: "MONTHLY" },
  { code: "ADMISSION", name: "Admission fee", nameBn: "ভর্তি ফি", category: "ADMISSION", frequency: "ONE_TIME" },
  { code: "EXAM", name: "Examination fee", nameBn: "পরীক্ষার ফি", category: "EXAM", frequency: "TERM" },
  { code: "LAB", name: "Laboratory fee", nameBn: "ল্যাব ফি", category: "LAB", frequency: "YEARLY" },
  { code: "TRANSPORT", name: "Transport fee", nameBn: "পরিবহন ফি", category: "TRANSPORT", frequency: "MONTHLY" },
  { code: "SESSION", name: "Session charge", nameBn: "সেশন চার্জ", category: "SESSION", frequency: "YEARLY" },
] as const;

/** Monthly tuition by class sort order (taka). */
const tuitionFor = (sortOrder: number) => (sortOrder <= 5 ? 900 : sortOrder <= 8 ? 1200 : sortOrder <= 10 ? 1500 : 2200);

export async function seedFinance(db: ControlPrismaClient) {
  if ((await db.feeType.count()) > 0) {
    console.log("Finance seed skipped: fee types already present.");
    return;
  }
  const secret = process.env.RECEIPT_SIGNING_SECRET;
  if (!secret || secret.length < 32) throw new Error("RECEIPT_SIGNING_SECRET is required to seed signed receipts");
  await db.$transaction(
    async (tx) => {
      const tenants = await tx.tenant.findMany({ where: { slug: { in: ["dhaka-ideal", "ctg-model"] } }, orderBy: { slug: "desc" } });
      for (const t of tenants) await seedTenant(tx, t.id, secret);
    },
    { timeout: 300_000, maxWait: 10_000 },
  );
  console.log("Seeded fees: structures, Sep–Nov 2026 tuition invoices, payments, receipts, a reversal and concessions.");
}

async function seedTenant(db: Tx, tenantId: string, secret: string) {
  const random = rng(tenantId.charCodeAt(3) + 11);
  const inst = await db.institution.findFirstOrThrow({ where: { tenantId } });
  const year = await db.academicYear.findFirstOrThrow({ where: { tenantId, name: "2026" } });
  const member = async (role: string) =>
    (await db.membership.findFirst({ where: { tenantId, status: "ACTIVE", roles: { some: { role: { key: role } } } }, select: { userId: true } }))?.userId;
  const owner = (await member("TENANT_OWNER"))!;
  const accountant = (await member("ACCOUNTANT")) ?? owner;
  const approver = (await member("INSTITUTION_ADMIN")) ?? owner;
  // Separation of duties (FR-063): the approver must differ from the requester.
  const approverId =
    approver !== accountant
      ? approver
      : ((await db.membership.findFirst({ where: { tenantId, status: "ACTIVE", userId: { not: accountant } }, select: { userId: true } }))?.userId ?? null);

  const types = new Map<string, string>();
  for (const f of FEE_TYPES) {
    const row = await db.feeType.create({ data: { tenantId, institutionId: inst.id, ...f } });
    types.set(f.code, row.id);
  }

  const counters = { invoice: 0, payment: 0, receipt: 0 };
  const no = (prefix: string, k: keyof typeof counters) => `${prefix}-2026-${String(++counters[k]).padStart(6, "0")}`;

  const classes = await db.schoolClass.findMany({ where: { tenantId, institutionId: inst.id }, orderBy: { sortOrder: "asc" } });
  type Line = { feeTypeId: string; label: string; amountMinor: bigint };
  const structures = new Map<string, { id: string; monthly: Line[]; exam: Line[] }>();
  for (const c of classes) {
    const tuition = tk(tuitionFor(c.sortOrder));
    const lines: Line[] = [
      { feeTypeId: types.get("TUITION")!, label: "Monthly tuition", amountMinor: tuition },
      { feeTypeId: types.get("EXAM")!, label: "Half-yearly exam fee", amountMinor: tk(c.sortOrder <= 5 ? 400 : 600) },
      ...(c.sortOrder >= 9 ? [{ feeTypeId: types.get("LAB")!, label: "Science lab fee", amountMinor: tk(800) }] : []),
      { feeTypeId: types.get("TRANSPORT")!, label: "School bus (optional)", amountMinor: tk(1000) },
    ];
    const s = await db.feeStructure.create({
      data: {
        tenantId, institutionId: inst.id, academicYearId: year.id, classId: c.id, name: `${c.name} — 2026 fees`,
        items: { create: lines.map((l, i) => ({ ...l, sortOrder: i })) },
      },
      include: { items: { orderBy: { sortOrder: "asc" } } },
    });
    structures.set(c.id, { id: s.id, monthly: [lines[0]!], exam: [lines[1]!] });
  }

  const enrollments = await db.enrollment.findMany({
    where: { tenantId, academicYearId: year.id, status: "ACTIVE" },
    include: { student: { select: { id: true, fullName: true } } },
    orderBy: [{ classId: "asc" }, { rollNo: "asc" }],
  });

  const months = [
    { period: "2026-09", issue: "2026-09-01", due: "2026-09-10", payRate: 0.92 },
    { period: "2026-10", issue: "2026-10-01", due: "2026-10-10", payRate: 0.78 },
    { period: "2026-11", issue: "2026-11-01", due: "2026-11-10", payRate: 0.45 },
  ];
  const methods: Method[] = ["CASH", "CASH", "CASH", "MOBILE_BANKING", "MOBILE_BANKING", "BANK_TRANSFER", "CHEQUE"];
  let reversalDone = false;
  let concessionsDone = 0;

  for (const e of enrollments) {
    const st = structures.get(e.classId);
    if (!st) continue;
    const bills: { lines: Line[]; billingKey: string; issue: string; due: string; payRate: number; note: string }[] = [
      ...months.map((m) => ({ lines: st.monthly, billingKey: `${st.id}:${m.period}`, issue: m.issue, due: m.due, payRate: m.payRate, note: `Tuition — ${m.period}` })),
      { lines: st.exam, billingKey: `${st.id}:HY-2026`, issue: "2026-06-01", due: "2026-06-15", payRate: 0.95, note: "Half-yearly exam fee" },
    ];
    for (const b of bills) {
      const inv = await db.invoice.create({
        data: {
          tenantId, institutionId: inst.id, academicYearId: year.id, studentId: e.studentId, enrollmentId: e.id,
          number: no("INV", "invoice"), billingKey: b.billingKey, issueDate: d(b.issue), dueDate: d(b.due), createdById: accountant, note: b.note,
          items: { create: b.lines.map((l, i) => ({ feeTypeId: l.feeTypeId, description: l.label, amountMinor: l.amountMinor, sortOrder: i })) },
        },
        include: { items: true },
      });
      const item = inv.items[0]!;

      // A few merit scholarships (approved by someone other than the requester) and one pending request.
      if (approverId && b.note.startsWith("Tuition — 2026-11") && concessionsDone < 3 && random() < 0.15) {
        const pending = concessionsDone === 2;
        const c = await db.concession.create({
          data: {
            tenantId, invoiceItemId: item.id, type: pending ? "WAIVER" : "SCHOLARSHIP", amountMinor: item.amountMinor / 2n,
            reason: pending ? "Family hardship after flood — guardian request letter on file" : "Merit scholarship: top 3 in half-yearly examination",
            requestedById: accountant, requestedAt: d("2026-11-03"),
          },
        });
        if (!pending) await db.concession.update({ where: { id: c.id }, data: { status: "APPROVED", decidedById: approverId, decidedAt: d("2026-11-04"), decisionNote: "Approved per scholarship policy" } });
        concessionsDone++;
      }

      if (random() > b.payRate) continue;
      const fresh = await db.invoiceItem.findUniqueOrThrow({ where: { id: item.id } });
      const dueNow = fresh.amountMinor - fresh.discountMinor - fresh.paidMinor;
      if (dueNow <= 0n) continue;
      const partial = random() < 0.12;
      const amount = partial ? (dueNow / 2n / 100n) * 100n : dueNow;
      const method = methods[Math.floor(random() * methods.length)]!;
      const dayOffset = Math.floor(random() * 14);
      const received = new Date(d(b.issue).getTime() + dayOffset * 86_400_000);
      const receivedIso = received.toISOString().slice(0, 10);
      const payNo = no("PAY", "payment");
      const pay = await db.payment.create({
        data: {
          tenantId, institutionId: inst.id, studentId: e.studentId, number: payNo, method, status: "CONFIRMED", amountMinor: amount,
          receivedOn: received, reference: method === "CASH" ? null : `${method === "MOBILE_BANKING" ? "BK" : method === "CHEQUE" ? "CHQ" : "TRX"}${Math.floor(random() * 1e8)}`,
          idempotencyKey: randomUUID(), requestHash: createHash("sha256").update(`seed:${payNo}`).digest("hex"),
          recordedById: accountant, confirmedAt: received, payerName: null,
        },
      });
      await db.paymentAllocation.create({ data: { tenantId, paymentId: pay.id, invoiceId: inv.id, invoiceItemId: item.id, amountMinor: amount } });
      const rctNo = no("RCT", "receipt");
      const code = newVerificationCode();
      await db.receipt.create({
        data: {
          tenantId, paymentId: pay.id, number: rctNo, verificationCode: code, issuedById: accountant, issuedAt: received,
          signature: signReceipt(secret, { tenantId, receiptNumber: rctNo, paymentNumber: payNo, amountMinor: amount, receivedOn: receivedIso, verificationCode: code }),
        },
      });

      // One bounced cheque, reversed with a reason (BR-011: never deleted).
      if (!reversalDone && method === "CHEQUE" && b.note.startsWith("Tuition — 2026-10")) {
        const rev = await db.paymentReversal.create({
          data: {
            tenantId, paymentId: pay.id, type: "REVERSAL", amountMinor: amount, reason: "Cheque dishonoured by the bank (insufficient funds)",
            idempotencyKey: randomUUID(), reversedById: owner, reversedOn: d("2026-10-20"),
          },
        });
        await db.paymentAllocation.create({ data: { tenantId, paymentId: pay.id, invoiceId: inv.id, invoiceItemId: item.id, amountMinor: -amount, reversalId: rev.id } });
        await db.payment.update({ where: { id: pay.id }, data: { status: "REVERSED" } });
        reversalDone = true;
      }
    }
  }

  for (const [k, v] of Object.entries(counters)) {
    await db.tenantCounter.upsert({
      where: { tenantId_key: { tenantId, key: `${k}:2026` } },
      create: { tenantId, key: `${k}:2026`, value: v },
      update: { value: v },
    });
  }
}
