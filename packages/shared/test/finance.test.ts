import { test } from "node:test";
import assert from "node:assert/strict";
import { allocateFifo, minorSchema, minorToDecimalString, parseMoneyToMinor, recordPaymentSchema, TENANT_ROLE_PERMISSIONS, toCsv } from "../src/index.ts";

test("money parsing never uses floats and accepts Bangla digits", () => {
  assert.equal(parseMoneyToMinor("1,250.5"), 125050n);
  assert.equal(parseMoneyToMinor("৳ ১২৫০"), 125000n);
  assert.equal(parseMoneyToMinor("0.1"), 10n);
  assert.equal(parseMoneyToMinor("12.345"), null);
  assert.equal(parseMoneyToMinor("-5"), null);
  assert.equal(minorToDecimalString(125050n), "1250.50");
  // 0.1 + 0.2 class of bugs cannot happen: everything is integer paisa.
  assert.equal(parseMoneyToMinor("0.1")! + parseMoneyToMinor("0.2")!, 30n);
});

test("JSON money must be an integer string of paisa", () => {
  assert.equal(minorSchema.parse("125050"), 125050n);
  assert.equal(minorSchema.safeParse("1250.50").success, false);
  assert.equal(minorSchema.safeParse(1250.5 as unknown as string).success, false);
});

test("FIFO allocation: oldest due first, partial last, remainder is credit", () => {
  const r = allocateFifo(700_00n, [
    { id: "dec", outstanding: 500_00n, dueDate: "2026-12-10", createdAt: "2026-12-01" },
    { id: "nov", outstanding: 500_00n, dueDate: "2026-11-10", createdAt: "2026-11-01" },
    { id: "paid", outstanding: 0n, dueDate: "2026-10-10", createdAt: "2026-10-01" },
  ]);
  assert.deepEqual(r.allocations, [{ itemId: "nov", amount: 500_00n }, { itemId: "dec", amount: 200_00n }]);
  assert.equal(r.unallocated, 0n);
  assert.equal(allocateFifo(1200_00n, [{ id: "a", outstanding: 1000_00n, dueDate: "2026-01-01", createdAt: "x" }]).unallocated, 200_00n);
});

test("non-cash payments need a reference; idempotency key is mandatory", () => {
  const base = { studentId: crypto.randomUUID(), amountMinor: "1000", receivedOn: "2026-11-30" };
  assert.equal(recordPaymentSchema.safeParse({ ...base, idempotencyKey: crypto.randomUUID(), method: "BANK_TRANSFER" }).success, false);
  assert.equal(recordPaymentSchema.safeParse({ ...base, method: "CASH" }).success, false);
  assert.equal(recordPaymentSchema.safeParse({ ...base, idempotencyKey: crypto.randomUUID(), method: "CASH" }).success, true);
});

test("CSV escapes quotes and neutralises spreadsheet formulas", () => {
  const csv = toCsv(["name", "note", "amount"], [["রাফি \"R\"", "=HYPERLINK(\"x\")", "-1250.50"]]);
  assert.ok(csv.startsWith("﻿"));
  assert.ok(csv.includes('"রাফি ""R"""'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes(",-1250.50"));
});

test("accountants cannot approve their own concessions (separation of duties)", () => {
  assert.equal(TENANT_ROLE_PERMISSIONS.ACCOUNTANT.includes("concession.approve"), false);
  assert.equal(TENANT_ROLE_PERMISSIONS.INSTITUTION_ADMIN.includes("concession.approve"), true);
});
