"use client";

import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, ChevronRight, Clock, Megaphone, Trophy, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ErrorBlock, LoadingBlock } from "@/components/app/page";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { useMoney } from "@/lib/client/finance";
import { childName, PortalPage, type PortalChild } from "@/lib/client/portal";
import { useSession } from "@/lib/client/session";
import { cn } from "@/lib/utils";

interface Overview {
  enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string; campus: { name: string } }; academicYear: { name: string } } | null;
  attendance: { month: string; present: number; late: number; absent: number; excused: number; rate: number | null; today: string | null };
  dues: { dueMinor: string; nextDueDate: string | null };
  latestResult: { exam: { name: string; nameBn: string | null }; gpa: number; letter: string; isPass: boolean; rank: number | null } | null;
  today: { period: number; startTime: string | null; endTime: string | null; subject: { name: string; nameBn: string | null }; room: { code: string } | null; teacher: { employee: { fullName: string } } | null }[];
}
interface Notice { id: string; title: string; body: string; publishedAt: string; pinned: boolean }

/** FR-075/076: a phone-sized summary of the selected child's day. */
export function PortalHome() {
  const t = useTranslations("portal");
  const { me } = useSession();
  return <PortalPage title={t("hello", { name: me?.user.fullName.split(" ")[0] ?? "" })}>{(child) => <Overview child={child} />}</PortalPage>;
}

function Overview({ child }: { child: PortalChild }) {
  const t = useTranslations("portal");
  const ta = useTranslations("attendance.statuses");
  const lang = useLocale();
  const { money, fmt } = useMoney();
  const q = useQuery({ queryKey: ["portal-overview", child.id], queryFn: () => api<Overview>(`tenant/portal/students/${child.id}/overview`) });
  const notices = useQuery({ queryKey: ["announcements"], queryFn: () => api<Notice[]>("tenant/announcements") });
  if (q.isLoading) return <LoadingBlock rows={6} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const bn = lang === "bn";
  const date = (iso: string) => fmt.date(new Date(`${iso.slice(0, 10)}T00:00:00Z`), "text", { day: "numeric", month: "short", timeZone: "UTC" });
  const due = BigInt(d.dues.dueMinor);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border bg-card p-4">
        <p className="text-lg font-semibold">{childName(lang, child)}</p>
        <p className="text-sm text-muted-foreground">
          {child.studentNo}
          {d.enrollment && ` · ${bn && d.enrollment.class.nameBn ? d.enrollment.class.nameBn : d.enrollment.class.name} ${d.enrollment.section.name}${d.enrollment.rollNo ? ` · ${bn ? "রোল" : "Roll"} ${d.enrollment.rollNo}` : ""}`}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Tile href="/portal/attendance" icon={CalendarCheck} label={t("attendanceMonth")} value={d.attendance.rate == null ? "—" : `${fmt.number(d.attendance.rate, "data", { maximumFractionDigits: 1 })}%`}
          hint={t("todayStatus", { status: d.attendance.today ? ta(d.attendance.today as "PRESENT") : t("notMarked") })}
          tone={d.attendance.today === "ABSENT" ? "warn" : undefined} />
        <Tile href="/portal/fees" icon={Wallet} label={t("dues")} value={due > 0n ? money(due) : t("noDues")}
          hint={due > 0n && d.dues.nextDueDate ? t("nextDue", { date: date(d.dues.nextDueDate) }) : undefined} tone={due > 0n ? "warn" : "ok"} />
        <Tile href="/portal/results" icon={Trophy} label={t("latestResult")} className="col-span-2"
          value={d.latestResult ? `${d.latestResult.letter} · ${t("gpa", { gpa: fmt.number(d.latestResult.gpa, "data", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}` : "—"}
          hint={d.latestResult ? `${bn && d.latestResult.exam.nameBn ? d.latestResult.exam.nameBn : d.latestResult.exam.name}${d.latestResult.rank ? ` · ${t("position", { rank: d.latestResult.rank })}` : ""}` : t("noResults")} />
      </div>

      <section className="rounded-2xl border bg-card">
        <h2 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold"><Clock className="size-4" /> {t("todayClasses")}</h2>
        {!d.today.length ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("noClassesToday")}</p>
        ) : (
          <ol className="divide-y">
            {d.today.map((c) => (
              <li key={c.period} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="num w-24 shrink-0 text-xs text-muted-foreground">{c.startTime}–{c.endTime}</span>
                <span className="flex-1 font-medium">{bn && c.subject.nameBn ? c.subject.nameBn : c.subject.name}</span>
                <span className="text-right text-xs text-muted-foreground">{[c.teacher?.employee.fullName, c.room?.code].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="rounded-2xl border bg-card">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Megaphone className="size-4" /> {t("recentNotices")}</h2>
          <Link href="/notices" className="text-xs text-primary">{t("viewAll")}</Link>
        </div>
        <ul className="divide-y">
          {notices.data?.slice(0, 3).map((n) => (
            <li key={n.id}>
              <Link href={`/notices/${n.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{n.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{date(n.publishedAt)} · {n.body}</span>
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Tile({ href, icon: Icon, label, value, hint, tone, className }: { href: string; icon: typeof Clock; label: string; value: string; hint?: string; tone?: "warn" | "ok"; className?: string }) {
  return (
    <Link href={href} className={cn("block rounded-2xl border bg-card p-4 hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none", className)}>
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icon className="size-3.5" /> {label}</p>
      <p className={cn("num mt-1 text-xl font-semibold", tone === "warn" && "text-amber-700 dark:text-amber-400", tone === "ok" && "text-emerald-700 dark:text-emerald-400")}>{value}</p>
      {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
    </Link>
  );
}
