import assert from "node:assert/strict";
import { test } from "node:test";
import * as shared from "../src/index.ts";

test("no *UpdateSchema invents values: an absent key stays absent", () => {
  const bases: Record<string, unknown> = { updateStudentSchema: {}, };
  for (const [name, schema] of Object.entries(shared)) {
    if (!/UpdateSchema$|^update\w+Schema$/.test(name) || /Membership|subscription/i.test(name)) continue;
    const r = (schema as { safeParse: (v: unknown) => { success: boolean; data?: object } }).safeParse(bases[name] ?? {});
    if (r.success) assert.deepEqual(r.data, {}, name);
  }
  assert.deepEqual(shared.planUpdateSchema.parse({ name: "Only name" }), { name: "Only name" });
  assert.deepEqual(shared.employeeUpdateSchema.parse({ phone: "01711000999" }), { phone: "01711000999" });
  assert.equal(shared.employeeUpdateSchema.safeParse({ status: "ARCHIVED" }).success, false);
});

test("login accepts e-mail, mobile and EMPLOYEE-ID@school", () => {
  const id = (identifier: string) => shared.loginSchema.safeParse({ identifier, password: "x" }).data?.identifier;
  assert.equal(id("emp-00002@Dhaka-Ideal"), "EMP-00002@dhaka-ideal");
  assert.equal(id("A.B@Example.test"), "a.b@example.test");
  assert.equal(id("017 1100-0101"), "01711000101");
  assert.equal(id("EMP-00002"), undefined);
});
