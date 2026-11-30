import { BarChart3, BookOpen, Building2, CalendarRange, ClipboardCheck, GraduationCap, Layers, NotebookPen, Upload, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@shikkhadesk/shared";

export interface AppNavItem {
  key:
    | "nav.studentDirectory" | "nav.import" | "nav.staffDirectory" | "nav.years" | "nav.classesSections" | "nav.subjects" | "nav.grading" | "nav.institution"
    | "nav.takeAttendance" | "nav.attendanceSummary" | "nav.examsResults";
  href: string;
  icon: LucideIcon;
  permission: Permission;
}
export interface AppNavGroup {
  key: "group.people" | "group.academic" | "group.admin" | "nav.assessment";
  items: AppNavItem[];
}

/** Built from PERMISSIONS (never role names). Hidden items are still enforced by the API. */
export const APP_NAV: AppNavGroup[] = [
  {
    key: "group.people",
    items: [
      { key: "nav.studentDirectory", href: "/students", icon: GraduationCap, permission: "student.read" },
      { key: "nav.import", href: "/students/import", icon: Upload, permission: "student.manage" },
      { key: "nav.staffDirectory", href: "/staff", icon: Users, permission: "staff.read" },
    ],
  },
  {
    key: "nav.assessment",
    items: [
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

/** First page the user can actually open. */
export function homeFor(permissions: Set<string>) {
  for (const g of APP_NAV) for (const i of g.items) if (permissions.has(i.permission)) return i.href;
  return "/select-tenant";
}
