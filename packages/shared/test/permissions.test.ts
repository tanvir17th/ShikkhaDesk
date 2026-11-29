import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_PERMISSIONS, PLATFORM_ROLE_PERMISSIONS, TENANT_ROLE_PERMISSIONS, TENANT_ROLES, loginSchema } from "../src/index.ts";

test("no tenant role carries a platform permission", () => {
  for (const role of TENANT_ROLES) {
    for (const p of TENANT_ROLE_PERMISSIONS[role]) assert.ok(!p.startsWith("platform."), `${role} has ${p}`);
  }
});

test("platform roles carry only platform permissions", () => {
  for (const perms of Object.values(PLATFORM_ROLE_PERMISSIONS)) for (const p of perms) assert.ok(p.startsWith("platform."));
});

test("every role permission exists in the catalog", () => {
  for (const perms of [...Object.values(TENANT_ROLE_PERMISSIONS), ...Object.values(PLATFORM_ROLE_PERMISSIONS)])
    for (const p of perms) assert.ok(ALL_PERMISSIONS.includes(p));
});

test("only the owner can change tenant settings", () => {
  for (const role of TENANT_ROLES)
    assert.equal(TENANT_ROLE_PERMISSIONS[role].includes("tenant.settings.manage"), role === "TENANT_OWNER");
});

test("login identifier normalises email case and phone spacing", () => {
  assert.equal(loginSchema.parse({ identifier: " Rahim@Example.COM ", password: "x" }).identifier, "rahim@example.com");
  assert.equal(loginSchema.parse({ identifier: "017 1234-5678", password: "x" }).identifier, "01712345678");
  assert.equal(loginSchema.safeParse({ identifier: "rahim", password: "x" }).success, false);
});
