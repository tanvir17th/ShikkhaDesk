import { TENANT_ROLE_PERMISSIONS, type Permission } from "@shikkhadesk/shared";
import { describe, expect, it } from "vitest";
import { can, canDelegate, visibleScope } from "../src/authz/access-policy.js";
import type { Principal, ScopedGrant } from "../src/authz/principal.js";

const grant = (roleKey: keyof typeof TENANT_ROLE_PERMISSIONS, scope: Partial<ScopedGrant> & Pick<ScopedGrant, "scopeType">): ScopedGrant => ({
  roleKey,
  institutionId: null,
  campusId: null,
  permissions: new Set(TENANT_ROLE_PERMISSIONS[roleKey]),
  ...scope,
});
const principal = (grants: ScopedGrant[], platform: Permission[] = []): Principal => ({
  userId: "u",
  sessionId: "s",
  platformRoles: [],
  platformPermissions: new Set(platform),
  tenant: { tenantId: "t", membershipId: "m", grants },
});

describe("access policy (pure)", () => {
  const campusAdmin = principal([grant("CAMPUS_ADMIN", { scopeType: "CAMPUS", campusId: "c1", institutionId: "i1" })]);
  const instAdmin = principal([grant("INSTITUTION_ADMIN", { scopeType: "INSTITUTION", institutionId: "i1" })]);
  const multi = principal([
    grant("TEACHER", { scopeType: "CAMPUS", campusId: "c1" }),
    grant("ACADEMIC_COORDINATOR", { scopeType: "INSTITUTION", institutionId: "i1" }),
  ]);

  it("campus scope covers only that campus", () => {
    expect(can(campusAdmin, "student.read", { campusId: "c1", institutionId: "i1" })).toBe(true);
    expect(can(campusAdmin, "student.read", { campusId: "c2", institutionId: "i1" })).toBe(false);
    expect(can(campusAdmin, "student.read", { institutionId: "i1" })).toBe(false);
  });

  it("institution scope covers its campuses but not other institutions", () => {
    expect(can(instAdmin, "campus.read", { campusId: "c2", institutionId: "i1" })).toBe(true);
    expect(can(instAdmin, "campus.read", { campusId: "c9", institutionId: "i2" })).toBe(false);
  });

  it("multiple roles combine as a union (FR-004)", () => {
    expect(can(multi, "marks.enter", { campusId: "c1", institutionId: "i1" })).toBe(true); // teacher
    expect(can(multi, "exam.manage", { campusId: "c2", institutionId: "i1" })).toBe(true); // coordinator
    expect(can(multi, "marks.enter", { campusId: "c2", institutionId: "i1" })).toBe(false);
    expect(can(multi, "payment.reverse")).toBe(false);
  });

  it("platform permissions never come from tenant roles, and vice versa", () => {
    const owner = principal([grant("TENANT_OWNER", { scopeType: "TENANT" })]);
    expect(can(owner, "platform.tenants.read")).toBe(false);
    const sa: Principal = { ...principal([], ["platform.tenants.read"]), tenant: null };
    expect(can(sa, "platform.tenants.read")).toBe(true);
    expect(can(sa, "student.read")).toBe(false);
  });

  it("delegation requires holding every permission of the role at that scope", () => {
    expect(canDelegate(instAdmin, TENANT_ROLE_PERMISSIONS.TEACHER, { institutionId: "i1", campusId: "c1" })).toBe(true);
    expect(canDelegate(instAdmin, TENANT_ROLE_PERMISSIONS.TEACHER, { institutionId: "i2" })).toBe(false);
    expect(canDelegate(instAdmin, TENANT_ROLE_PERMISSIONS.TENANT_OWNER, {})).toBe(false);
  });

  it("visibleScope narrows collections", () => {
    expect(visibleScope(campusAdmin, "student.read")).toEqual({ institutionIds: [], campusIds: ["c1"] });
    expect(visibleScope(principal([grant("TENANT_OWNER", { scopeType: "TENANT" })]), "student.read")).toBeNull();
  });
});
