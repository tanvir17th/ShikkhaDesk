import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  FileClock,
  GraduationCap,
  Home,
  LayoutDashboard,
  LifeBuoy,
  Megaphone,
  MoreHorizontal,
  NotebookPen,
  Settings,
  ShieldCheck,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { MessageKey } from "@/lib/i18n/messages";

/**
 * Navigation is derived from PERMISSIONS, never from role names (FR-005, SRS §3).
 * Hiding an item is a convenience only — every route and API re-checks on the server.
 */
export type Permission =
  | "platform.tenants.read"
  | "platform.billing.read"
  | "platform.support.access"
  | "platform.audit.read"
  | "platform.health.read"
  | "dashboard.read"
  | "student.read"
  | "admission.read"
  | "staff.read"
  | "academic.manage"
  | "timetable.read"
  | "attendance.record"
  | "attendance.read"
  | "exam.read"
  | "marks.enter"
  | "finance.read"
  | "communication.send"
  | "report.read"
  | "tenant.settings"
  | "portal.self"
  | "audit.read";

export interface NavItem {
  key: MessageKey;
  icon: LucideIcon;
  href: string;
  permission: Permission;
  badge?: number;
}
export interface NavGroup {
  key: MessageKey;
  items: NavItem[];
}

export type Persona = "platform" | "admin" | "accountant" | "teacher" | "portal";

export const PERSONA_PERMISSIONS: Record<Persona, ReadonlySet<Permission>> = {
  platform: new Set([
    "platform.tenants.read",
    "platform.billing.read",
    "platform.support.access",
    "platform.audit.read",
    "platform.health.read",
  ]),
  admin: new Set([
    "dashboard.read", "student.read", "admission.read", "staff.read", "academic.manage",
    "timetable.read", "attendance.read", "exam.read", "finance.read", "communication.send",
    "report.read", "tenant.settings", "audit.read",
  ]),
  accountant: new Set(["dashboard.read", "student.read", "finance.read", "report.read"]),
  teacher: new Set(["dashboard.read", "timetable.read", "attendance.record", "marks.enter", "student.read"]),
  portal: new Set(["portal.self"]),
};

/** Sidebar navigation (desktop / tablet). */
export const SIDEBAR_NAV: NavGroup[] = [
  {
    key: "group.platform",
    items: [
      { key: "nav.tenants", icon: Building2, href: "/platform/tenants", permission: "platform.tenants.read" },
      { key: "nav.plans", icon: CreditCard, href: "/platform/plans", permission: "platform.billing.read" },
      { key: "nav.support", icon: LifeBuoy, href: "/platform/support", permission: "platform.support.access", badge: 2 },
      { key: "nav.platformHealth", icon: Activity, href: "/platform/health", permission: "platform.health.read" },
      { key: "nav.audit", icon: FileClock, href: "/platform/audit", permission: "platform.audit.read" },
    ],
  },
  {
    key: "group.overview",
    items: [{ key: "nav.dashboard", icon: LayoutDashboard, href: "/dashboard", permission: "dashboard.read" }],
  },
  {
    key: "group.people",
    items: [
      { key: "nav.students", icon: GraduationCap, href: "/students", permission: "student.read" },
      { key: "nav.admissions", icon: UserPlus, href: "/admissions", permission: "admission.read", badge: 14 },
      { key: "nav.staff", icon: Users, href: "/staff", permission: "staff.read" },
    ],
  },
  {
    key: "group.academic",
    items: [
      { key: "nav.academics", icon: BookOpen, href: "/academics", permission: "academic.manage" },
      { key: "nav.timetable", icon: CalendarDays, href: "/timetable", permission: "timetable.read" },
      { key: "nav.attendance", icon: ClipboardCheck, href: "/attendance", permission: "attendance.read" },
      { key: "nav.attendance", icon: ClipboardCheck, href: "/attendance/take", permission: "attendance.record" },
      { key: "nav.exams", icon: NotebookPen, href: "/exams", permission: "exam.read" },
      { key: "nav.marks", icon: NotebookPen, href: "/marks", permission: "marks.enter" },
    ],
  },
  {
    key: "group.finance",
    items: [{ key: "nav.finance", icon: Wallet, href: "/finance", permission: "finance.read" }],
  },
  {
    key: "group.engage",
    items: [
      { key: "nav.communication", icon: Megaphone, href: "/communication", permission: "communication.send" },
      { key: "nav.reports", icon: BarChart3, href: "/reports", permission: "report.read" },
    ],
  },
  {
    key: "group.admin",
    items: [
      { key: "nav.audit", icon: ShieldCheck, href: "/audit", permission: "audit.read" },
      { key: "nav.settings", icon: Settings, href: "/settings", permission: "tenant.settings" },
    ],
  },
];

/** Bottom tab bar for narrow containers (teacher workspace + portal). Max 5 items. */
export const BOTTOM_NAV: Partial<Record<Persona, NavItem[]>> = {
  teacher: [
    { key: "nav.today", icon: Home, href: "/today", permission: "dashboard.read" },
    { key: "nav.attendance", icon: ClipboardCheck, href: "/attendance/take", permission: "attendance.record" },
    { key: "nav.marks", icon: NotebookPen, href: "/marks", permission: "marks.enter" },
    { key: "nav.classes", icon: BookOpen, href: "/classes", permission: "timetable.read" },
    { key: "nav.more", icon: MoreHorizontal, href: "/more", permission: "dashboard.read" },
  ],
  portal: [
    { key: "nav.home", icon: Home, href: "/portal", permission: "portal.self" },
    { key: "nav.attendance", icon: ClipboardCheck, href: "/portal/attendance", permission: "portal.self" },
    { key: "nav.results", icon: GraduationCap, href: "/portal/results", permission: "portal.self" },
    { key: "nav.fees", icon: Wallet, href: "/portal/fees", permission: "portal.self", badge: 1 },
    { key: "nav.notices", icon: Bell, href: "/portal/notices", permission: "portal.self" },
  ],
};

export function navFor(persona: Persona): NavGroup[] {
  const perms = PERSONA_PERMISSIONS[persona];
  return SIDEBAR_NAV.map((g) => ({ ...g, items: g.items.filter((i) => perms.has(i.permission)) })).filter(
    (g) => g.items.length > 0,
  );
}
