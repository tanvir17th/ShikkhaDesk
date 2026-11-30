import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptInvitationSchema, bdLocalPhone, normalizeBdPhone } from "../src/index.ts";

test("normalizes every common way of writing a Bangladeshi mobile to +880 E.164", () => {
  for (const v of ["01711000101", "+8801711000101", "8801711000101", "008801711000101", "1711000101", "017-1100-0101", "(+880) 1711 000101", "017.1100.0101"]) {
    assert.equal(normalizeBdPhone(v), "+8801711000101", v);
  }
  assert.equal(bdLocalPhone("+8801711000101"), "01711000101");
});

test("rejects landlines, wrong operators, wrong lengths and foreign numbers", () => {
  for (const v of ["0212345678", "01211000101", "0171100010", "017110001011", "+14155550123", "", null, undefined, "abc"]) {
    assert.equal(normalizeBdPhone(v as string), null, String(v));
  }
});

test("invitation registration needs a real identifier and a 10+ character password", () => {
  assert.equal(acceptInvitationSchema.safeParse({ mode: "register", fullName: "A B", identifier: "01711000101", password: "short" }).success, false);
  assert.equal(acceptInvitationSchema.safeParse({ mode: "register", fullName: "A B", identifier: "not-a-phone", password: "long-enough-pw" }).success, false);
  assert.equal(acceptInvitationSchema.safeParse({ mode: "register", fullName: "A B", identifier: "01711000101", password: "long-enough-pw" }).success, true);
});
