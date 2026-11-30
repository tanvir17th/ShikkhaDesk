"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock, PageBody, PageHeader } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { homeFor } from "@/components/app/nav";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { useSession } from "@/lib/client/session";
import { cn } from "@/lib/utils";

interface DashboardData {
  today: string;
  finance: {
    todayMinor: string; monthMinor: string; outstandingMinor: string;
    currentYear: { billedMinor: string; collectedMinor: string; dueMinor: string; collectionRate: number | null };
    overdue: { minor: string; invoices: number; students: number };
    series: { date: string; netMinor: string }[];
    byMethod: { method: string; count: number; minor: string }[];
  } | null;
  attendance: {
    scope: "institution" | "my-sections";
    today: { date: string; rate: number | null; present: number; late: number; absent: number; excused: number };
    sectionsSubmittedToday: number;
    series: { date: string; rate: number | null }[];
  } | null;
  enrollment: { active: number; admittedThisMonth: number; byClass: { classId: string; name: string; nameBn: string | null; count: number }[] } | null;
  teaching: {
    classes: { sectionId: string; name: string; class: { name: string; nameBn: string | null }; students: number; classTeacher: boolean; subjects: { id: string; name: string; nameBn: string | null }[]; attendance: "DRAFT" | "SUBMITTED" | null }[];
    today: { period: number; sectionId: string; startTime: string | null; endTime: string | null; subject: { id: string; name: string; nameBn: string | null }; room: { code: string } | null; section: { name: string; class: { name: string; nameBn: string | null } } }[];
  } | null;
  approvals: { pendingConcessions: number } | null;
}

/** FR-079: what the caller's permissions cover — and nothing else. */
export function Dashboard() {
  const t = useTranslations("dashboard");
  const tm = useTranslations("finance.methods");
  const lang = useLocale();
  const { me } = useSession();
  const router = useRouter();
  const { money, fmt } = useMoney();
  const allowed = !!me?.permissions.includes("dashboard.read");
  // Students and guardians have no staff dashboard: send them to their portal home.
  useEffect(() => {
    if (me && !allowed) router.replace(homeFor(new Set(me.permissions)));
  }, [me, allowed, router]);
  const q = useQuery({ queryKey: ["dashboard"], enabled: allowed, queryFn: () => api<DashboardData>("tenant/dashboard"), refetchInterval: 60_000 });
  const d = q.data;
  const pct = (v: number | null) => (v == null ? "—" : fmt.percent(v / 100, "data", 1));
  const day = (iso: string) => fmt.date(new Date(`${iso}T00:00:00Z`), "text", { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <>
      <PageHeader title={t("title")} description={me?.activeTenant ? t("greeting", { name: me.activeTenant.tenantName }) : undefined} />
      <PageBody>
        {!allowed || q.isLoading ? (
          <LoadingBlock rows={6} />
        ) : q.error || !d ? (
          <ErrorBlock error={q.error} onRetry={() => q.refetch()} />
        ) : (
          <>
            {d.approvals && d.approvals.pendingConcessions > 0 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-violet-500/30 bg-violet-500/5 px-4 py-3 text-sm">
                <span className="font-medium">{t("approvals")}:</span>
                <span>{t("pendingConcessions", { count: d.approvals.pendingConcessions })}</span>
                <Button asChild size="sm" variant="outline" className="ml-auto">
                  <Link href="/finance/concessions?status=PENDING">{t("review")} <ArrowRight /></Link>
                </Button>
              </div>
            )}

            {me?.teaching.only && !d.teaching && <p role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">{t("noTeaching")}</p>}
            {d.teaching && <Teaching data={d.teaching} today={d.today} />}

            {d.finance && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label={t("collectedToday")} value={money(d.finance.todayMinor)} />
                <Kpi label={t("collectedMonth")} value={money(d.finance.monthMinor)} />
                <Kpi label={t("outstanding")} value={money(d.finance.outstandingMinor)} href="/reports?report=outstanding-dues" />
                <Kpi
                  label={t("overdue")}
                  value={money(d.finance.overdue.minor)}
                  hint={t("overdueStudents", { count: d.finance.overdue.students, invoices: d.finance.overdue.invoices })}
                  tone={BigInt(d.finance.overdue.minor) > 0n ? "warn" : undefined}
                  href="/finance/invoices?overdue=true"
                />
              </div>
            )}

            {d.finance && (
              <div className="grid gap-3 lg:grid-cols-3">
                <Card title={t("last14")} className="lg:col-span-2">
                  <Bars data={d.finance.series.map((s) => ({ label: day(s.date), value: Number(BigInt(s.netMinor) / 100n), title: `${day(s.date)}: ${money(s.netMinor)}` }))} />
                </Card>
                <Card title={t("collectionRate")}>
                  <p className="num text-3xl font-semibold">{pct(d.finance.currentYear.collectionRate)}</p>
                  <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={pct(d.finance.currentYear.collectionRate)}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, d.finance.currentYear.collectionRate ?? 0)}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t("rateOf", { collected: money(d.finance.currentYear.collectedMinor), billed: money(d.finance.currentYear.billedMinor) })}
                  </p>
                  {d.finance.byMethod.length > 0 && (
                    <>
                      <p className="mt-5 mb-2 text-xs font-semibold text-muted-foreground">{t("byMethod")}</p>
                      <ul className="space-y-1.5 text-sm">
                        {d.finance.byMethod.map((m) => (
                          <li key={m.method} className="flex justify-between gap-2">
                            <span>{tm(m.method as "CASH")} <span className="text-muted-foreground num">· {m.count}</span></span>
                            <span className="num">{money(m.minor)}</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </Card>
              </div>
            )}

            {(d.attendance || d.enrollment) && (
              <div className="grid gap-3 lg:grid-cols-3">
                {d.attendance && (
                  <Card title={d.attendance.scope === "my-sections" ? t("attendanceMine") : t("attendanceToday")}>
                    <p className="num text-3xl font-semibold">{d.attendance.today.rate == null ? t("notTaken") : pct(d.attendance.today.rate)}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t("sectionsSubmitted", { count: d.attendance.sectionsSubmittedToday })}</p>
                    <p className="mt-5 mb-2 text-xs font-semibold text-muted-foreground">{t("last7")}</p>
                    <Bars data={d.attendance.series.map((s) => ({ label: day(s.date), value: s.rate ?? 0, title: `${day(s.date)}: ${pct(s.rate)}` }))} max={100} small />
                  </Card>
                )}
                {d.enrollment && (
                  <Card title={t("activeStudents")} className={d.attendance ? "lg:col-span-2" : "lg:col-span-3"}>
                    <p className="num text-3xl font-semibold">{fmt.number(d.enrollment.active, "data")}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{t("admitted", { count: d.enrollment.admittedThisMonth })}</p>
                    <p className="mt-5 mb-2 text-xs font-semibold text-muted-foreground">{t("byClass")}</p>
                    <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                      {d.enrollment.byClass.map((c) => {
                        const max = Math.max(...d.enrollment!.byClass.map((x) => x.count), 1);
                        return (
                          <li key={c.classId} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-2">
                            <span className="truncate">{lang === "bn" && c.nameBn ? c.nameBn : c.name}</span>
                            <span className="h-2 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary/70" style={{ width: `${(c.count / max) * 100}%` }} /></span>
                            <span className="num text-right">{c.count}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                )}
              </div>
            )}

            {!d.finance && !d.attendance && !d.enrollment && <p className="rounded-xl border bg-card p-8 text-center text-sm text-muted-foreground">{t("nothing")}</p>}
          </>
        )}
      </PageBody>
    </>
  );
}

/** Teacher's day: my classes (roll-call state) and today's periods, one tap from attendance. */
function Teaching({ data, today }: { data: NonNullable<DashboardData["teaching"]>; today: string }) {
  const t = useTranslations("dashboard");
  const bn = useLocale() === "bn";
  const n = (x: { name: string; nameBn: string | null }) => (bn && x.nameBn ? x.nameBn : x.name);
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card title={t("myClasses")}>
        <ul className="divide-y">
          {data.classes.map((c) => (
            <li key={c.sectionId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <Link href={`/students?section=${c.sectionId}`} className="font-medium hover:underline">{n(c.class)} · {c.name}</Link>
                <span className="block text-xs text-muted-foreground">{[c.classTeacher && t("classTeacher"), ...c.subjects.map(n), t("studentCount", { count: c.students })].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="text-xs text-muted-foreground">{t(`roll.${c.attendance ?? "NONE"}`)}</span>
              <Button asChild size="sm" variant="outline"><Link href={`/attendance?section=${c.sectionId}`}>{t("attendanceAction")}</Link></Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card title={t("todayPeriods")}>
        {!data.today.length ? <p className="text-sm text-muted-foreground">{t("noPeriodsToday")}</p> : (
          <ul className="divide-y">
            {data.today.map((e) => (
              <li key={`${e.period}-${e.sectionId}`} className="flex items-center gap-3 py-2 text-sm">
                <span className="num w-24 text-xs text-muted-foreground">{e.startTime ? `${e.startTime}–${e.endTime}` : `P${e.period}`}</span>
                <Link className="min-w-0 flex-1 hover:underline" href={`/attendance?section=${e.sectionId}&date=${today}&mode=period&subject=${e.subject.id}&period=${e.period}`}>{n(e.subject)} · {n(e.section.class)} {e.section.name}</Link>
                {e.room && <span className="font-mono text-xs text-muted-foreground">{e.room.code}</span>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Kpi({ label, value, hint, tone, href }: { label: string; value: string; hint?: string; tone?: "warn"; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("num mt-1 text-2xl font-semibold tracking-tight", tone === "warn" && "text-amber-700 dark:text-amber-400")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  const cls = "block rounded-xl border bg-card p-4";
  return href ? <Link href={href} className={cn(cls, "hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}>{body}</Link> : <div className={cls}>{body}</div>;
}

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card p-4", className)}>
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Minimal accessible bar chart: each bar has a text title; values also readable in reports. */
function Bars({ data, max, small }: { data: { label: string; value: number; title: string }[]; max?: number; small?: boolean }) {
  const top = max ?? Math.max(...data.map((d) => d.value), 1);
  return (
    <div>
      <ul className={cn("flex items-end gap-1", small ? "h-20" : "h-40")} role="list">
        {data.map((d, i) => (
          <li key={i} className="flex h-full flex-1 flex-col justify-end" title={d.title}>
            <span className="sr-only">{d.title}</span>
            <span className={cn("block rounded-t-sm", d.value > 0 ? "bg-primary/80" : "bg-muted")} style={{ height: `${Math.max(2, (Math.max(0, d.value) / top) * 100)}%` }} />
          </li>
        ))}
      </ul>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{data[0]?.label}</span>
        <span>{data.at(-1)?.label}</span>
      </div>
    </div>
  );
}
