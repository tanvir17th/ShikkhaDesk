"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GRADING_SCALE, gradeFor, MOCK_STUDENTS } from "@/lib/mock/students";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";

const COMPONENTS = [
  { id: "cq", label: "Creative (CQ)", max: 70 },
  { id: "mcq", label: "MCQ", max: 30 },
] as const;
type CompId = (typeof COMPONENTS)[number]["id"];

const ROWS = MOCK_STUDENTS.filter((s) => s.status === "active").slice(0, 12).map((s, i) => ({ ...s, roll: i + 1 }));
const SEED: Record<string, Partial<Record<CompId, string>>> = {
  [ROWS[0]!.id]: { cq: "58", mcq: "27" },
  [ROWS[1]!.id]: { cq: "61.5", mcq: "24" },
  [ROWS[2]!.id]: { cq: "AB", mcq: "AB" },
  [ROWS[3]!.id]: { cq: "74", mcq: "22" }, // 74 > 70: out of range, never saved
};

type Validation = { ok: true; value: number | "AB" | null } | { ok: false; message: string };

/** FR-056: values validated against component max; AB = absent; one decimal place. */
function validate(raw: string | undefined, max: number): Validation {
  const v = (raw ?? "").trim();
  if (v === "") return { ok: true, value: null };
  if (/^ab$/i.test(v)) return { ok: true, value: "AB" };
  if (!/^\d+(\.\d)?$/.test(v)) return { ok: false, message: "Numbers only (one decimal), or AB" };
  const n = Number(v);
  if (n > max) return { ok: false, message: `Max is ${max}` };
  return { ok: true, value: n };
}

export function MarkEntryGrid() {
  const { lang, fmt } = useTenantPreview();
  const [values, setValues] = useState(SEED);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("saved");
  const [savedAt, setSavedAt] = useState<string>("");
  const refs = useRef(new Map<string, HTMLInputElement>());
  const firstRender = useRef(true);

  const errors = useMemo(() => {
    let n = 0;
    for (const r of ROWS) for (const c of COMPONENTS) if (!validate(values[r.id]?.[c.id], c.max).ok) n++;
    return n;
  }, [values]);
  const missing = useMemo(
    () => ROWS.reduce((n, r) => n + COMPONENTS.filter((c) => !(values[r.id]?.[c.id] ?? "").trim()).length, 0),
    [values],
  );

  // Debounced autosave of VALID cells only (invalid cells are never persisted).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState("saving");
    const id = setTimeout(() => {
      setSaveState("saved");
      setSavedAt(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    }, 700);
    return () => clearTimeout(id);
  }, [values]);

  const move = (row: number, col: number) => refs.current.get(`${row}:${col}`)?.focus();

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-3">
        <div>
          <h3 className="font-semibold">Half-Yearly 2026 · Class 9-A · Physics</h3>
          <p className="text-xs text-muted-foreground">
            Grading: {GRADING_SCALE.id} v{GRADING_SCALE.version} · Enter / ↓ next student · ↑ previous · Tab next component
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs" aria-live="polite">
          {errors > 0 && (
            <Badge variant="destructive">
              <AlertCircle /> {errors} cell{errors > 1 ? "s" : ""} need attention
            </Badge>
          )}
          {saveState === "saving" ? (
            <span className="flex items-center gap-1 text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Saving…
            </span>
          ) : (
            <span className="flex items-center gap-1 text-success">
              <Check className="size-3" /> Saved{savedAt && ` · ${savedAt}`}
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="bg-surface-muted text-xs text-muted-foreground">
            <tr>
              <th className="sticky left-0 z-10 w-12 border-b bg-surface-muted px-3 py-2 text-right font-semibold">Roll</th>
              <th className="sticky left-12 z-10 min-w-44 border-r border-b bg-surface-muted px-3 py-2 text-left font-semibold">Student</th>
              {COMPONENTS.map((c) => (
                <th key={c.id} className="w-32 border-b px-3 py-2 text-right font-semibold">
                  {c.label} <span className="font-normal">/ {c.max}</span>
                </th>
              ))}
              <th className="w-24 border-b px-3 py-2 text-right font-semibold">Total / 100</th>
              <th className="w-24 border-b px-3 py-2 text-center font-semibold">Grade</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r, ri) => {
              const results = COMPONENTS.map((c) => validate(values[r.id]?.[c.id], c.max));
              const absent = results.every((x) => x.ok && x.value === "AB");
              const nums = results.map((x) => (x.ok && typeof x.value === "number" ? x.value : null));
              const complete = results.every((x) => x.ok && x.value !== null);
              const total = nums.reduce<number>((a, b) => a + (b ?? 0), 0);
              const grade = complete && !absent ? gradeFor(total) : null;
              return (
                <tr key={r.id} className="group/row">
                  <td className="sticky left-0 border-b bg-card px-3 font-mono text-muted-foreground num group-focus-within/row:bg-accent">{fmt.number(r.roll)}</td>
                  <td className="sticky left-12 truncate border-r border-b bg-card px-3 font-medium group-focus-within/row:bg-accent">{r.name[lang]}</td>
                  {COMPONENTS.map((c, ci) => {
                    const res = results[ci]!;
                    const errId = `err-${r.id}-${c.id}`;
                    return (
                      <td key={c.id} className="h-11 border-b px-2 align-top">
                        <input
                          ref={(el) => {
                            if (el) refs.current.set(`${ri}:${ci}`, el);
                          }}
                          inputMode="decimal"
                          enterKeyHint="next"
                          autoComplete="off"
                          aria-label={`${c.label} for ${r.name.en}, max ${c.max}`}
                          aria-invalid={!res.ok}
                          aria-describedby={!res.ok ? errId : undefined}
                          value={values[r.id]?.[c.id] ?? ""}
                          onChange={(e) => setValues((v) => ({ ...v, [r.id]: { ...v[r.id], [c.id]: e.target.value.toUpperCase() } }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === "ArrowDown") {
                              e.preventDefault();
                              move(ri + 1, ci);
                            } else if (e.key === "ArrowUp") {
                              e.preventDefault();
                              move(ri - 1, ci);
                            }
                          }}
                          onFocus={(e) => e.currentTarget.select()}
                          className={cn(
                            "mt-1.5 h-8 w-full rounded-md border border-input bg-transparent px-2 text-right font-medium tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                            !res.ok && "border-destructive bg-destructive-subtle text-destructive-subtle-foreground focus-visible:ring-destructive/30",
                          )}
                        />
                        {!res.ok && (
                          <p id={errId} className="pt-0.5 pb-1 text-right text-[11px] text-destructive">
                            {res.message}
                          </p>
                        )}
                      </td>
                    );
                  })}
                  <td className="border-b px-3 font-semibold num">{absent ? "—" : complete ? fmt.number(total, "data", { maximumFractionDigits: 1 }) : ""}</td>
                  <td className="border-b px-3 text-center">
                    {absent ? (
                      <Badge variant="muted">AB</Badge>
                    ) : (
                      grade && (
                        <Badge variant={grade.grade === "F" ? "destructive" : grade.grade.startsWith("A") ? "success" : "secondary"} className="font-mono">
                          {grade.grade} · {grade.gp.toFixed(2)}
                        </Badge>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t px-4 py-3 text-sm">
        <span className="text-muted-foreground num">{missing} cells empty</span>
        <Button className="ml-auto" disabled={errors > 0 || missing > 0}>
          Submit for review
        </Button>
      </div>
    </div>
  );
}
