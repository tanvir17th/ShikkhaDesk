import type { PlatformRoleKey, TenantRoleKey } from "./roles.ts";

/**
 * The permission catalog. Authorization is ALWAYS evaluated against these keys
 * (never role names) on the server, for every protected operation (FR-005).
 * Adding a key here + a migration seed is the only way to introduce a permission.
 */
export const PERMISSIONS = {
  // ── Platform (SaaS control plane) ──────────────────────────────────────────
  "platform.tenants.read": "List and view tenant accounts",
  "platform.tenants.manage": "Create, activate, suspend and archive tenants (FR-010)",
  "platform.plans.manage": "Manage subscription plans and entitlements (FR-011)",
  "platform.billing.read": "View SaaS subscriptions and invoices",
  "platform.billing.manage": "Change tenant subscriptions and record SaaS invoices (FR-012 – FR-016)",
  "platform.support.access": "Request time-bound support access (FR-088)",
  "platform.audit.read": "Review platform-level audit events",
  "platform.health.read": "View platform health and operations",

  // ── Tenant administration ──────────────────────────────────────────────────
  "dashboard.read": "View role-scoped dashboards",
  "tenant.settings.read": "View tenant settings",
  "tenant.settings.manage": "Change tenant settings and branding",
  "tenant.subscription.read": "View own plan, usage and subscription status (FR-016)",
  "member.read": "List members and their roles",
  "member.invite": "Invite people to the tenant (FR-003)",
  "member.manage": "Activate, suspend and deactivate members (FR-003)",
  "role.read": "View roles and their permissions",
  "role.assign": "Assign or remove roles on memberships",
  "role.manage": "Create and edit custom roles",
  "institution.read": "View institutions",
  "institution.manage": "Create and edit institutions",
  "campus.read": "View campuses",
  "campus.manage": "Create and edit campuses",
  "audit.read": "Review tenant audit log",

  // ── Academic & operational modules (enforced as modules land) ──────────────
  "student.read": "View student records",
  "student.manage": "Create and update student records",
  "student.password_reset": "Reset a student's portal password (FR-002)",
  "admission.read": "View admission enquiries and applications",
  "admission.manage": "Review and decide admissions",
  "staff.read": "View staff records",
  "staff.manage": "Manage staff records and assignments",
  "academic.read": "View academic structure",
  "academic.manage": "Manage years, classes, sections and subjects",
  "timetable.read": "View timetables",
  "timetable.manage": "Create and publish timetables",
  "attendance.read": "View attendance",
  "attendance.record": "Record attendance for assigned classes",
  "attendance.correct": "Correct submitted attendance (BR-007)",
  "exam.read": "View examinations",
  "exam.manage": "Configure examinations",
  "marks.enter": "Enter marks within assignment scope",
  "result.approve": "Review and approve results",
  "result.publish": "Publish approved results (BR-006)",
  "finance.read": "View fees, invoices and payments",
  "fee.manage": "Configure fee types and structures",
  "invoice.manage": "Generate and adjust invoices",
  "payment.record": "Record payments",
  "payment.reverse": "Reverse or refund confirmed payments (BR-011)",
  "concession.approve": "Approve or reject discounts, scholarships and waivers (FR-063)",
  "communication.send": "Publish announcements",
  "report.read": "View reports",
  "report.export": "Export reports (audited, FR-082)",

  // ── Self-service portals ───────────────────────────────────────────────────
  "portal.self": "Student self-service portal",
  "portal.guardian": "Guardian portal for linked students",
} as const satisfies Record<string, string>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];
export const isPermission = (v: string): v is Permission => Object.hasOwn(PERMISSIONS, v);

const TENANT_PERMISSIONS = ALL_PERMISSIONS.filter((p) => !p.startsWith("platform.") && !p.startsWith("portal."));
const without = (list: Permission[], ...excluded: Permission[]) => list.filter((p) => !excluded.includes(p));

/** Default permissions of each system role template. Tenants may add custom roles later. */
export const TENANT_ROLE_PERMISSIONS: Record<TenantRoleKey, readonly Permission[]> = {
  TENANT_OWNER: TENANT_PERMISSIONS,
  INSTITUTION_ADMIN: without(TENANT_PERMISSIONS, "tenant.settings.manage", "role.manage"),
  CAMPUS_ADMIN: [
    "dashboard.read", "member.read", "role.read", "institution.read", "campus.read",
    "student.read", "student.manage", "student.password_reset", "admission.read", "admission.manage", "staff.read",
    "academic.read", "timetable.read", "timetable.manage", "attendance.read", "attendance.correct",
    "exam.read", "finance.read", "communication.send", "report.read",
  ],
  ACADEMIC_COORDINATOR: [
    "dashboard.read", "institution.read", "campus.read", "student.read", "staff.read",
    "academic.read", "academic.manage", "timetable.read", "timetable.manage", "attendance.read",
    "exam.read", "exam.manage", "result.approve", "report.read", "communication.send",
  ],
  TEACHER: ["dashboard.read", "institution.read", "campus.read", "student.read", "academic.read", "timetable.read", "attendance.read", "attendance.record", "exam.read", "marks.enter"],
  ACCOUNTANT: [
    // academic.read: fee structures are per academic year and class.
    "dashboard.read", "institution.read", "campus.read", "academic.read", "student.read", "finance.read", "fee.manage", "invoice.manage",
    "payment.record", "payment.reverse", "report.read", "report.export",
  ],
  ADMISSION_OFFICER: ["dashboard.read", "institution.read", "campus.read", "academic.read", "student.read", "student.manage", "admission.read", "admission.manage"],
  STUDENT: ["portal.self"],
  GUARDIAN: ["portal.guardian"],
};

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRoleKey, readonly Permission[]> = {
  SAAS_SUPER_ADMIN: ALL_PERMISSIONS.filter((p) => p.startsWith("platform.")),
  SAAS_SUPPORT_OPERATOR: ["platform.tenants.read", "platform.support.access", "platform.health.read"],
};
