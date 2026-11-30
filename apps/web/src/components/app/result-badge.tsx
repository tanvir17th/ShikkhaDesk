"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";

const V = { DRAFT: "muted", REVIEWED: "info", APPROVED: "success", PUBLISHED: "default" } as const;

/** Phase 1 status language for the result workflow (FR-058). */
export function ResultStatusBadge({ status }: { status: string }) {
  const t = useTranslations("exams.statuses");
  return <Badge variant={V[status as keyof typeof V] ?? "muted"}>{t(status as "DRAFT")}</Badge>;
}
