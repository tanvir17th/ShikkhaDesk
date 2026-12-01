import { UserRound, Bell, CalendarClock, Clock3, LifeBuoy, ScrollText, CalendarDays, ClipboardList, Home, Megaphone, Trophy, Wallet, BadgePercent, BarChart3, BookOpen, Building2, CalendarRange, ClipboardCheck, FileSpreadsheet, FileText, GraduationCap, HandCoins, LayoutDashboard, Layers, NotebookPen, ReceiptText, Settings2, Upload, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@shikkhadesk/shared";

export interface AppNavItem {
  key:
    | "nav.studentDirectory" | "nav.import" | "nav.staffDirectory" | "nav.years" | "nav.classesSections" | "nav.subjects" | "nav.grading" | "nav.institution"
    | "nav.takeAttendance" | "nav.attendanceSummary" | "nav.examsResults"
    | "nav.dashboard" | "nav.collect" | "nav.invoices" | "nav.payments" | "nav.concessions" | "nav.feeSetup" | "nav.reports"
    | "nav.admissions" | "nav.timetable" | "nav.timetableSetup" | "nav.notices"
    | "nav.portalHome" | "nav.portalTimetable" | "nav.portalAttendance" | "nav.portalResults" | "nav.portalFees" | "nav.portalNotices" | "nav.portalAccount"
    | "nav.myDashboard" | "nav.myStudents" | "nav.classRoutine" | "nav.examsMarks"
    | "nav.platformDashboard" | "nav.platformTenants" | "nav.platformPlans" | "nav.platformSubscriptions" | "nav.platformSupport" | "nav.platformAudit";
  href: string;
  icon: LucideIcon;
  /** Shown when the user holds ANY of these. */
  permission: Permission | Permission[];
}
export interface AppNavGroup {
  key: "group.people" | "group.academic" | "group.admin" | "nav.assessment" | "group.overview" | "group.finance" | "group.portal" | "group.teaching" | "group.platform" | "group.platformBilling";
  items: AppNavItem[];
}

/** Built from PERMISSIONS (never role names). Hidden items are still enforced by the API. */
const PORTAL: Permission[] = ["portal.self", "portal.guardian"];

export const APP_NAV: AppNavGroup[] = [
  {
    // Students & guardians (FR-075 – FR-078). Mobile shows these as bottom tabs.
    key: "group.portal",
    items: [
      { key: "nav.portalHome", href: "/portal", icon: Home, permission: PORTAL },
      { key: "nav.portalTimetable", href: "/portal/timetable", icon: CalendarClock, permission: PORTAL },
      { key: "nav.portalAttendance", href: "/portal/attendance", icon: CalendarDays, permission: PORTAL },
      { key: "nav.portalResults", href: "/portal/results", icon: Trophy, permission: PORTAL },
      { key: "nav.portalFees", href: "/portal/fees", icon: Wallet, permission: PORTAL },
      { key: "nav.portalNotices", href: "/notices", icon: Bell, permission: PORTAL },
      { key: "nav.portalAccount", href: "/portal/account", icon: UserRound, permission: PORTAL },
    ],
  },
  {
    key: "group.overview",
    items: [
      { key: "nav.dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.read" },
      { key: "nav.notices", href: "/notices", icon: Megaphone, permission: "dashboard.read" },
      { key: "nav.reports", href: "/reports", icon: FileSpreadsheet, permission: "report.read" },
    ],
  },
  {
    // Institution → student fees only. ShikkhaDesk's own SaaS billing lives under /platform.
    key: "group.finance",
    items: [
      { key: "nav.collect", href: "/finance/collect", icon: HandCoins, permission: "payment.record" },
      { key: "nav.invoices", href: "/finance/invoices", icon: FileText, permission: "finance.read" },
      { key: "nav.payments", href: "/finance/payments", icon: ReceiptText, permission: "finance.read" },
      { key: "nav.concessions", href: "/finance/concessions", icon: BadgePercent, permission: "finance.read" },
      { key: "nav.feeSetup", href: "/finance/setup", icon: Settings2, permission: "finance.read" },
    ],
  },
  {
    key: "group.people",
    items: [
      { key: "nav.studentDirectory", href: "/students", icon: GraduationCap, permission: "student.read" },
      { key: "nav.import", href: "/students/import", icon: Upload, permission: "student.manage" },
      { key: "nav.admissions", href: "/admissions", icon: ClipboardList, permission: "admission.read" },
      { key: "nav.staffDirectory", href: "/staff", icon: Users, permission: "staff.read" },
    ],
  },
  {
    key: "nav.assessment",
    items: [
      { key: "nav.timetable", href: "/timetable", icon: CalendarClock, permission: "timetable.read" },
      { key: "nav.timetableSetup", href: "/timetable/setup", icon: Clock3, permission: "timetable.manage" },
      { key: "nav.takeAttendance", href: "/attendance", icon: ClipboardCheck, permission: "attendance.read" },
      { key: "nav.attendanceSummary", href: "/attendance/summary", icon: BarChart3, permission: "attendance.read" },
      { key: "nav.examsResults", href: "/exams", icon: NotebookPen, permission: "exam.read" },
    ],
  },
  {
    key: "group.academic",
    items: [
      { key: "nav.years", href: "/academics/years", icon: CalendarRange, permission: "academic.read" },
      { key: "nav.classesSections", href: "/academics/classes", icon: Layers, permission: "academic.read" },
      { key: "nav.subjects", href: "/academics/subjects", icon: BookOpen, permission: "academic.read" },
      { key: "nav.grading", href: "/academics/grading", icon: GraduationCap, permission: "academic.read" },
    ],
  },
  {
    key: "group.admin",
    items: [{ key: "nav.institution", href: "/settings/institution", icon: Building2, permission: "institution.read" }],
  },
];

/** Teacher workspace: what a pure teacher needs, nothing administrative. */
export const TEACHER_NAV: AppNavGroup[] = [
  {
    key: "group.teaching",
    items: [
      { key: "nav.myDashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard.read" },
      { key: "nav.myStudents", href: "/students", icon: GraduationCap, permission: "student.read" },
      { key: "nav.classRoutine", href: "/timetable", icon: CalendarClock, permission: "timetable.read" },
      { key: "nav.takeAttendance", href: "/attendance", icon: ClipboardCheck, permission: "attendance.read" },
      { key: "nav.attendanceSummary", href: "/attendance/summary", icon: BarChart3, permission: "attendance.read" },
      { key: "nav.examsMarks", href: "/exams", icon: NotebookPen, permission: "exam.read" },
      { key: "nav.notices", href: "/notices", icon: Megaphone, permission: "dashboard.read" },
    ],
  },
];

/** SaaS console (SRS 5.2) — platform permissions only, never tenant ones. */
export const PLATFORM_NAV: AppNavGroup[] = [
  {
    key: "group.platform",
    items: [
      { key: "nav.platformDashboard", href: "/platform", icon: LayoutDashboard, permission: "platform.tenants.read" },
      { key: "nav.platformTenants", href: "/platform/tenants", icon: Building2, permission: "platform.tenants.read" },
      { key: "nav.platformSupport", href: "/platform/support", icon: LifeBuoy, permission: "platform.support.access" },
      { key: "nav.platformAudit", href: "/platform/audit-logs", icon: ScrollText, permission: "platform.audit.read" },
    ],
  },
  {
    key: "group.platformBilling",
    items: [
      { key: "nav.platformPlans", href: "/platform/plans", icon: Layers, permission: "platform.billing.read" },
      { key: "nav.platformSubscriptions", href: "/platform/subscriptions", icon: ReceiptText, permission: "platform.billing.read" },
    ],
  },
];

export const allowed = (permissions: Set<string>, need: Permission | Permission[]) => (Array.isArray(need) ? need.some((p) => permissions.has(p)) : permissions.has(need));

/** First page the user can actually open. */
export function homeFor(permissions: Set<string>) {
  for (const g of APP_NAV) for (const i of g.items) if (allowed(permissions, i.permission)) return i.href;
  // Platform staff without a tenant workspace land in the console.
  if ([...permissions].some((p) => p.startsWith("platform."))) return "/platform";
  return "/select-tenant";
}

export const isPlatformUser = (permissions: Iterable<string>) => [...permissions].some((p) => p.startsWith("platform."));
