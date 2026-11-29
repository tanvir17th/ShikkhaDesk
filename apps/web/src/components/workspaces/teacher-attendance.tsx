"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCheck, CloudOff, Loader2, Lock, PencilLine } from "lucide-react";
import { toast } from "sonner";
import { ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MOCK_STUDENTS } from "@/lib/mock/students";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";

export type AttendanceStatus = "P" | "A" | "L" | "E";
const CYCLE: AttendanceStatus[] = ["P", "A", "L", "E"];

/** Status is always letter + colour + label — never colour alone (WCAG 1.4.1). */
export const STATUS_STYLE: Record<AttendanceStatus, { chip: string; key: "attendance.present" | "attendance.absent" | "attendance.late" | "attendance.excused" }> = {
  P: { chip: "bg-success-subtle text-success-subtle-foreground ring-success/30", key: "attendance.present" },
  A: { chip: "bg-destructive-subtle text-destructive-subtle-foreground ring-destructive/40", key: "attendance.absent" },
  L: { chip: "bg-warning-subtle text-warning-subtle-foreground ring-warning/40", key: "attendance.late" },
  E: { chip: "bg-info-subtle text-info-subtle-foreground ring-info/30", key: "attendance.excused" },
};

const ROSTER = MOCK_STUDENTS.filter((s) => s.status === "active").slice(0, 28).map((s, i) => ({ ...s, roll: i + 1 }));
const DRAFT_KEY = "sd-demo-attendance-draft:8B:2026-11-30:P2";

export function TeacherAttendance() {
  const { t, lang, fmt } = useTenantPreview();
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>(() => Object.fromEntries(ROSTER.map((s) => [s.id, "P"])));
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [phase, setPhase] = useState<"draft" | "submitting" | "submitted">("draft");
  const [pendingCorrection, setPendingCorrection] = useState<{ id: string; next: AttendanceStatus } | null>(null);
  const [draftSaved, setDraftSaved] = useState(false);

  // Restore a local draft (survives a dropped connection or closed tab).
  useEffect(() => {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) {
      try {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from storage
        setMarks(JSON.parse(raw));
      } catch {}
    }
  }, []);
  useEffect(() => {
    if (phase !== "draft") return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(marks));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reflect persisted state
    setDraftSaved(true);
  }, [marks, phase]);

  const counts = useMemo(() => {
    const c = { P: 0, A: 0, L: 0, E: 0 };
    for (const v of Object.values(marks)) c[v]++;
    return c;
  }, [marks]);

  const tap = (id: string) => {
    const next = CYCLE[(CYCLE.indexOf(marks[id]!) + 1) % CYCLE.length]!;
    if (phase === "submitted") {
      setPendingCorrection({ id, next }); // BR-007: post-submission change needs a reason
      return;
    }
    setMarks((m) => ({ ...m, [id]: next }));
  };

  const submit = async () => {
    setPhase("submitting");
    const idempotencyKey = crypto.randomUUID();
    await new Promise((r) => setTimeout(r, 900));
    localStorage.removeItem(DRAFT_KEY);
    setPhase("submitted");
    toast.success(lang === "bn" ? "হাজিরা জমা হয়েছে" : "Attendance submitted", {
      description: `${counts.P} P · ${counts.A} A · ${counts.L} L · ${counts.E} E — key ${idempotencyKey.slice(0, 8)}`,
    });
  };

  return (
    <div className="flex min-h-full flex-col">
      <div className="space-y-1 border-b bg-card px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">{t("attendance.title")}</h2>
          {phase === "submitted" ? (
            <Badge variant="success">
              <Lock /> {lang === "bn" ? "জমা হয়েছে" : "Submitted"}
            </Badge>
          ) : (
            draftSaved && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <CloudOff className="size-3" /> {lang === "bn" ? "খসড়া ডিভাইসে সংরক্ষিত" : "Draft saved on device"}
              </span>
            )
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {lang === "bn" ? "ক্লাস ৮ · শাখা খ · ২য় পিরিয়ড · বাংলা ১ম পত্র" : "Class 8 · Section B · Period 2 · Bangla 1st Paper"} ·{" "}
          {fmt.date("2026-11-30T03:00:00Z", "text", { weekday: "short", day: "numeric", month: "short" })}
        </p>
        {phase === "draft" && (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setMarks(Object.fromEntries(ROSTER.map((s) => [s.id, "P"])))}>
            <CheckCheck /> {t("attendance.markAll")}
          </Button>
        )}
      </div>

      <ul className="flex-1 divide-y" aria-label="Class roster">
        {ROSTER.map((s) => {
          const st = marks[s.id]!;
          return (
            <li key={s.id}>
              <button
                onClick={() => tap(s.id)}
                aria-label={`${s.name[lang]}, roll ${s.roll}: ${t(STATUS_STYLE[st].key)}. Tap to change.`}
                className="flex min-h-14 w-full items-center gap-3 px-4 text-left outline-none hover:bg-accent focus-visible:bg-accent active:bg-accent"
              >
                <span className="w-7 font-mono text-sm text-muted-foreground num">{fmt.number(s.roll)}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{s.name[lang]}</span>
                {edited.has(s.id) && <PencilLine className="size-3.5 text-muted-foreground" aria-label="Corrected" />}
                <span
                  className={cn(
                    "flex h-9 min-w-[6.5rem] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1 transition-colors",
                    STATUS_STYLE[st].chip,
                  )}
                >
                  <span className="font-mono">{st}</span>
                  <span className="text-xs font-medium">{t(STATUS_STYLE[st].key)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {/* Sticky footer: live counters + one primary action, thumb-reachable. */}
      <div className="sticky bottom-0 space-y-2 border-t bg-card/95 px-4 py-3 backdrop-blur">
        <div className="grid grid-cols-4 gap-1.5 text-center text-xs" aria-live="polite">
          {(CYCLE as AttendanceStatus[]).map((k) => (
            <div key={k} className={cn("rounded-md py-1 ring-1", STATUS_STYLE[k].chip)}>
              <div className="text-base font-bold num text-center">{fmt.number(counts[k])}</div>
              {t(STATUS_STYLE[k].key)}
            </div>
          ))}
        </div>
        {phase !== "submitted" ? (
          <Button size="touch" className="w-full" onClick={submit} disabled={phase === "submitting"}>
            {phase === "submitting" && <Loader2 className="animate-spin" />}
            {t("attendance.submit")} ({fmt.number(ROSTER.length)})
          </Button>
        ) : (
          <p className="text-center text-xs text-muted-foreground">
            {lang === "bn" ? "পরিবর্তন করতে শিক্ষার্থীর নামে চাপুন — কারণ লাগবে।" : "Tap a student to correct — a reason is required."}
          </p>
        )}
      </div>

      <ReasonDialog
        open={!!pendingCorrection}
        onOpenChange={(o) => !o && setPendingCorrection(null)}
        title="Correct submitted attendance"
        description={
          pendingCorrection && (
            <>
              Change <strong>{ROSTER.find((s) => s.id === pendingCorrection.id)?.name[lang]}</strong> from{" "}
              <strong>{marks[pendingCorrection.id]}</strong> to <strong>{pendingCorrection.next}</strong>. The original value stays in history.
            </>
          )
        }
        actionLabel="Save correction"
        onConfirm={() => {
          if (!pendingCorrection) return;
          setMarks((m) => ({ ...m, [pendingCorrection.id]: pendingCorrection.next }));
          setEdited((e) => new Set(e).add(pendingCorrection.id));
          setPendingCorrection(null);
          toast.success("Correction saved and audited");
        }}
      />
    </div>
  );
}
