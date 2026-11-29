import { test } from "node:test";
import assert from "node:assert/strict";
import { BD_DEFAULTS, createFormatter } from "../src/index.ts";

test("lakh/crore grouping in English with Latin digits", () => {
  const f = createFormatter("en");
  assert.equal(f.number(1250000), "12,50,000");
  assert.equal(f.money(125000050), "৳12,50,000.50");
});

test("Bangla UI: Latin digits in data context, Bangla digits in text context", () => {
  const f = createFormatter("bn");
  assert.equal(f.number(1250000, "data"), "12,50,000");
  assert.equal(f.number(1250000, "text"), "১২,৫০,০০০");
  assert.equal(f.money(125000050, "text"), "৳১২,৫০,০০০.৫০");
});

test("international grouping is a tenant setting", () => {
  const f = createFormatter("en", { ...BD_DEFAULTS, grouping: "international" });
  assert.equal(f.number(1250000), "1,250,000");
});

test("money never loses precision on large minor-unit values", () => {
  const f = createFormatter("en");
  assert.equal(f.money(9007199254740993n), "৳9,00,71,99,25,47,409.93");
  assert.equal(f.money(-1250050), "−৳12,500.50");
});

test("dates render in the institution timezone", () => {
  const f = createFormatter("en");
  // 2026-11-30T20:00Z is already 1 Dec in Dhaka (UTC+6)
  assert.match(f.date("2026-11-30T20:00:00Z"), /^1 Dec 2026$/);
});
