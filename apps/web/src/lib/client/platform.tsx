"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { BD_DEFAULTS, createFormatter } from "@shikkhadesk/locale";
import { Badge } from "@/components/ui/badge";

/** SaaS console helpers: money in the PLAN's currency (BDT or USD), dates, status badges. */
export function usePlatformFmt() {
  const lang = useLocale() === "bn" ? "bn" : "en";
  return useMemo(() => {
    const bdt = createFormatter(lang, BD_DEFAULTS);
    const usd = createFormatter(lang, { ...BD_DEFAULTS, grouping: "international", currency: { code: "USD", symbol: "$", minorUnits: 2 } });
    return {
      money: (minor: string | bigint | null | undefined, currency = "BDT") => (minor == null ? "—" : (currency === "USD" ? usd : bdt).money(BigInt(minor), "data")),
      date: (iso: string | null | undefined) => (iso ? bdt.date(new Date(iso), "text") : "—"),
      dateTime: (iso: string | null | undefined) => (iso ? bdt.date(new Date(iso), "text", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"),
      number: (n: number) => bdt.number(n, "data"),
    };
  }, [lang]);
}

const TENANT_TONE = { TRIAL: "info", ACTIVE: "success", GRACE: "warning", SUSPENDED: "destructive", ARCHIVED: "muted" } as const;
const SUB_TONE = { TRIALING: "info", ACTIVE: "success", PAST_DUE: "warning", GRACE: "warning", CANCELED: "muted", EXPIRED: "muted" } as const;
const INVOICE_TONE = { DRAFT: "muted", OPEN: "info", PAID: "success", VOID: "muted", UNCOLLECTIBLE: "destructive" } as const;
const SUPPORT_TONE = { PENDING: "warning", ACTIVE: "success", DENIED: "destructive", REVOKED: "muted", EXPIRED: "muted" } as const;

export function PlatformStatus({ kind, status }: { kind: "tenant" | "subscription" | "invoice" | "support"; status: string }) {
  const t = useTranslations("platform.status");
  const tone = (kind === "tenant" ? TENANT_TONE : kind === "subscription" ? SUB_TONE : kind === "invoice" ? INVOICE_TONE : SUPPORT_TONE) as Record<string, "info" | "success" | "warning" | "destructive" | "muted">;
  return <Badge variant={tone[status] ?? "muted"}>{t(`${kind}.${status}` as "tenant.ACTIVE")}</Badge>;
}

export interface TenantRow {
  id: string; slug: string; name: string; status: string; createdAt: string;
  subscription: { id: string; status: string; plan: string; planName: string; currentPeriodEnd: string; trialEndsAt: string | null } | null;
  memberCount: number; institutionCount: number; activeStudents: number;
}
export interface Plan {
  id: string; code: string; name: string; priceMinor: string; currency: "BDT" | "USD"; billingInterval: "MONTHLY" | "YEARLY";
  entitlements: { maxStudents: number | null; maxCampuses: number | null; features: string[] }; isActive: boolean; subscriptions: number;
}
export interface SubscriptionRow {
  id: string; status: string; tenant: { id: string; name: string; slug: string; status: string };
  plan: { code: string; name: string; currency: string; priceMinor: string; billingInterval: string };
  currentPeriodStart: string; currentPeriodEnd: string; trialEndsAt: string | null; graceEndsAt: string | null; seats: { used: number; limit: number | null };
}
export interface SaasInvoiceRow {
  id: string; number: string; status: string; tenant: { id: string; name: string; slug: string }; currency: string;
  subtotalMinor: string; taxMinor: string; totalMinor: string; periodStart: string; periodEnd: string; issuedAt: string | null; dueAt: string | null; paidAt: string | null; providerRef: string | null;
}
export interface SupportGrant {
  id: string; tenantId: string; tenant: { name: string; slug: string } | null; reason: string; durationMinutes: number; status: string;
  requestedBy: string | null; requestedById: string; decidedBy: string | null; decisionNote: string | null; createdAt: string; decidedAt: string | null; expiresAt: string | null;
}
/** Major-unit text ("1,250.50") → minor-unit string, without floats. */
export function toMinor(text: string): string | null {
  const v = text.replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [maj, min = ""] = v.split(".");
  return (BigInt(maj!) * 100n + BigInt(min.padEnd(2, "0"))).toString();
}
export const toMajor = (minor: string) => {
  const b = BigInt(minor);
  return `${b / 100n}.${(b % 100n).toString().padStart(2, "0")}`;
};
