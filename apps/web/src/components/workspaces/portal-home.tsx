"use client";

import { useState } from "react";
import { CalendarClock, ChevronRight, GraduationCap, Megaphone, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";

const CHILDREN = [
  { id: "c1", name: { en: "Rafi", bn: "রাফি" }, cls: { en: "Class 8 · B", bn: "৮ম শ্রেণি · খ" }, initials: "R", att: 0.94, dues: 350000, gpa: 4.72 },
  { id: "c2", name: { en: "Anika", bn: "আনিকা" }, cls: { en: "Class 4 · A", bn: "৪র্থ শ্রেণি · ক" }, initials: "A", att: 0.88, dues: 0, gpa: 5.0 },
];

/** Guardian portal: card-based, mobile-first. Shows ONLY linked students (FR-076). */
export function PortalHome() {
  const { t, lang, fmt } = useTenantPreview();
  const [childId, setChildId] = useState("c1");
  const child = CHILDREN.find((c) => c.id === childId)!;

  return (
    <div className="mx-auto max-w-[60rem] space-y-4 p-4">
      {/* Child switcher — only rendered when the guardian has >1 linked student. */}
      <div role="tablist" aria-label="Your children" className="flex gap-2 overflow-x-auto pb-1">
        {CHILDREN.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={c.id === childId}
            onClick={() => setChildId(c.id)}
            className={cn(
              "flex shrink-0 items-center gap-2 rounded-full border py-1 pr-3.5 pl-1 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              c.id === childId ? "border-primary bg-secondary text-secondary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <span className={cn("flex size-8 items-center justify-center rounded-full text-xs font-bold", c.id === childId ? "bg-primary text-primary-foreground" : "bg-muted")}>
              {c.initials}
            </span>
            <span className="text-left leading-tight">
              {c.name[lang]}
              <span className="block text-[11px] font-normal opacity-80">{c.cls[lang]}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 @2xl/shell:grid-cols-2">
        {child.dues > 0 && (
          <div className="rounded-xl border border-warning/50 bg-warning-subtle p-4 text-warning-subtle-foreground @2xl/shell:col-span-2">
            <div className="flex items-center gap-3">
              <Wallet className="size-5 shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-medium">{t("portal.dues")}</p>
                <p className="text-2xl font-bold tabular-nums">{fmt.money(child.dues, "text")}</p>
                <p className="text-xs">{lang === "bn" ? "শেষ তারিখ " : "Due "}{fmt.date("2026-12-10T00:00:00Z", "text")}</p>
              </div>
              <Button size="touch" className="shrink-0">{t("portal.pay")}</Button>
            </div>
          </div>
        )}

        <Card icon={CalendarClock} title={t("portal.attendance")}>
          <p className="text-3xl font-bold tabular-nums">{fmt.percent(child.att, "text", 0)}</p>
          <Progress value={child.att * 100} className="mt-2 h-2" aria-label={t("portal.attendance")} />
          <p className="mt-2 text-xs text-muted-foreground">{lang === "bn" ? "২ দিন অনুপস্থিত · ১ দিন দেরি" : "2 days absent · 1 day late"}</p>
        </Card>

        <Card icon={GraduationCap} title={t("portal.latestResult")}>
          <div className="flex items-end gap-2">
            <p className="text-3xl font-bold tabular-nums">{fmt.number(child.gpa, "text", { minimumFractionDigits: 2 })}</p>
            <span className="pb-1 text-sm text-muted-foreground">GPA</span>
            <Badge variant="success" className="mb-1.5 ml-auto">{lang === "bn" ? "প্রকাশিত" : "Published"}</Badge>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{lang === "bn" ? "অর্ধবার্ষিক পরীক্ষা ২০২৬" : "Half-Yearly Exam 2026"}</p>
        </Card>

        <Card icon={CalendarClock} title={t("portal.nextExam")}>
          <p className="font-semibold">{lang === "bn" ? "বার্ষিক পরীক্ষা" : "Annual Examination"}</p>
          <p className="text-sm text-muted-foreground">{fmt.date("2026-12-14T03:00:00Z", "text", { weekday: "long", day: "numeric", month: "long" })}</p>
        </Card>

        <Card icon={Megaphone} title={t("nav.notices")}>
          <ul className="space-y-2 text-sm">
            <li className="flex items-center gap-2">
              <span className="size-2 rounded-full bg-primary" aria-label="Unread" />
              <span className="flex-1 truncate">{lang === "bn" ? "শীতকালীন ছুটির নোটিশ" : "Winter vacation notice"}</span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </li>
            <li className="flex items-center gap-2 text-muted-foreground">
              <span className="size-2" />
              <span className="flex-1 truncate">{lang === "bn" ? "অভিভাবক সভা — ৫ ডিসেম্বর" : "Parent meeting — 5 Dec"}</span>
              <ChevronRight className="size-4" />
            </li>
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Card({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-4">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-medium text-muted-foreground">
        <Icon className="size-4" /> {title}
      </h3>
      {children}
    </section>
  );
}
