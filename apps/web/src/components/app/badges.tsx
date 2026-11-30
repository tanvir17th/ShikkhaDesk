"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

type Variant = "success" | "info" | "warning" | "destructive" | "muted" | "secondary" | "default";

const STUDENT: Record<string, Variant> = { APPLICANT: "info", ACTIVE: "success", TRANSFERRED: "warning", GRADUATED: "secondary", WITHDRAWN: "destructive", ARCHIVED: "muted" };
const ENROLLMENT: Record<string, Variant> = { ACTIVE: "success", PROMOTED: "secondary", REPEATED: "warning", COMPLETED: "secondary", TRANSFERRED_OUT: "warning", WITHDRAWN: "destructive" };
const STAFF: Record<string, Variant> = { ACTIVE: "success", ON_LEAVE: "info", RESIGNED: "muted", SUSPENDED: "warning", TERMINATED: "destructive", RETIRED: "muted", ARCHIVED: "muted" };
const GRADING: Record<string, Variant> = { DRAFT: "warning", PUBLISHED: "success", RETIRED: "muted" };

export function StudentStatusBadge({ status }: { status: string }) {
  const t = useTranslations("students.statuses");
  return <Badge variant={STUDENT[status] ?? "muted"}>{t(status as "ACTIVE")}</Badge>;
}
export function EnrollmentStatusBadge({ status }: { status: string }) {
  const t = useTranslations("students.enrollmentStatuses");
  return <Badge variant={ENROLLMENT[status] ?? "muted"}>{t(status as "ACTIVE")}</Badge>;
}
export function StaffStatusBadge({ status }: { status: string }) {
  const t = useTranslations("staff.statuses");
  return <Badge variant={STAFF[status] ?? "muted"}>{t(status as "ACTIVE")}</Badge>;
}
export function GradingStatusBadge({ status }: { status: string }) {
  const t = useTranslations("academics.versionStatus");
  return <Badge variant={GRADING[status] ?? "muted"}>{t(status as "DRAFT")}</Badge>;
}
