"use client";

import { useEffect, useRef, useState } from "react";
import { createFormatter, type DigitSystem } from "@shikkhadesk/locale";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { Section, SubHeading } from "./section";

const SCALE = [
  { name: "Display", cls: "text-3xl font-semibold tracking-tight", en: "Annual Results 2026", bn: "বার্ষিক ফলাফল ২০২৬" },
  { name: "H1 · 24", cls: "text-2xl font-semibold tracking-tight", en: "Student profile", bn: "শিক্ষার্থীর প্রোফাইল" },
  { name: "H2 · 20", cls: "text-xl font-semibold", en: "Fee collection summary", bn: "ফি আদায়ের সারসংক্ষেপ" },
  { name: "H3 · 16", cls: "text-base font-semibold", en: "Guardian details", bn: "অভিভাবকের তথ্য" },
  { name: "Body · 14", cls: "text-sm", en: "Attendance is recorded per period and locked after submission.", bn: "প্রতিটি পিরিয়ডে হাজিরা নেওয়া হয় এবং জমা দেওয়ার পর তা লক হয়ে যায়।" },
  { name: "Small · 12", cls: "text-xs text-muted-foreground", en: "Last updated 2 minutes ago", bn: "সর্বশেষ হালনাগাদ ২ মিনিট আগে" },
];

const LEDGER = [
  { date: "2026-11-02", desc: "Tuition — November", debit: 350000, credit: 0 },
  { date: "2026-11-02", desc: "Exam fee — Half-Yearly", debit: 80000, credit: 0 },
  { date: "2026-11-05", desc: "Payment · bKash TXN 9F3K2L", debit: 0, credit: 300000 },
  { date: "2026-11-10", desc: "Scholarship (merit 25%)", debit: 0, credit: 87500 },
  { date: "2026-11-21", desc: "Library late fee", debit: 1050, credit: 0 },
];

export function TypographySection() {
  const { localeConfig, setDigits, setGrouping, fmt, lang } = useTenantPreview();
  const en = createFormatter("en", localeConfig);
  const bn = createFormatter("bn", localeConfig);
  const matrix: [string, (f: typeof en) => string][] = [
    ["Number · data", (f) => f.number(1250000, "data")],
    ["Number · text", (f) => f.number(1250000, "text")],
    ["Money · data (ledger)", (f) => f.money(125000050, "data")],
    ["Money · text (notice)", (f) => f.money(125000050, "text")],
    ["Percent · data", (f) => f.percent(0.9234, "data")],
    ["Date · text", (f) => f.date("2026-12-14T03:00:00Z", "text", { day: "numeric", month: "long", year: "numeric" })],
  ];

  // Running balance precomputed (pure render).
  const ledger = LEDGER.reduce<(typeof LEDGER[number] & { balance: number })[]>(
    (acc, r) => [...acc, { ...r, balance: (acc.at(-1)?.balance ?? 0) + r.debit - r.credit }],
    [],
  );
  return (
    <Section
      id="type"
      eyebrow="03 · Typography"
      title="Inter + Noto Sans Bengali"
      description={
        <>
          One stack, <code className="font-mono text-sm">Inter, “Noto Sans Bengali”, system-ui</code>: Latin glyphs come from Inter, Bengali glyphs (and ৳) fall
          through to Noto — so mixed strings just work. Bangla UI gets 1.7 line-height for matras; prose gets +6% size; data cells never change size.
        </>
      }
    >
      <div className="overflow-hidden rounded-xl border bg-card">
        {SCALE.map((s) => (
          <div key={s.name} className="grid items-baseline gap-2 border-b px-5 py-4 last:border-0 md:grid-cols-[7rem_1fr_1fr]">
            <span className="font-mono text-xs text-muted-foreground">{s.name}</span>
            <p className={s.cls}>{s.en}</p>
            <p className={s.cls} lang="bn">
              {s.bn}
            </p>
          </div>
        ))}
        <div className="border-t bg-surface-muted px-5 py-3 text-sm">
          Mixed: <strong>Rafi Karim (রাফি করিম)</strong> — Class 8-B, Roll 12 · বকেয়া ৳3,500 · ID <span className="font-mono">UHS-26-01012</span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <SubHeading>Tenant number settings</SubHeading>
          <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
            <Setting label="Digits in data (tables, ledgers, mark sheets)" value={localeConfig.digits.data} onChange={(v) => setDigits("data", v as DigitSystem)} options={[["latn", "Latin 012"], ["beng", "বাংলা ০১২"]]} />
            <Setting label="Digits in text (prose, dates, notices) · Bangla UI" value={localeConfig.digits.text} onChange={(v) => setDigits("text", v as DigitSystem)} options={[["latn", "Latin 012"], ["beng", "বাংলা ০১২"]]} />
            <Setting label="Grouping" value={localeConfig.grouping} onChange={(v) => setGrouping(v as "lakh" | "international")} options={[["lakh", "12,50,000"], ["international", "1,250,000"]]} />
            <p className="text-xs text-muted-foreground">English UI always uses Latin digits. Money is formatted from integer paisa — never floats.</p>
          </div>
          <table className="w-full overflow-hidden rounded-xl border bg-card text-sm">
            <thead className="bg-surface-muted text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Context</th>
                <th className="px-3 py-2 text-right font-semibold">EN UI</th>
                <th className="px-3 py-2 text-right font-semibold">BN UI</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {matrix.map(([label, fn]) => (
                <tr key={label}>
                  <td className="px-3 py-2 text-muted-foreground">{label}</td>
                  <td className="px-3 py-2 num">{fn(en)}</td>
                  <td className="px-3 py-2 num" lang="bn">
                    {fn(bn)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-3">
          <SubHeading>Student ledger · tabular figures</SubHeading>
          <div className="overflow-hidden rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Date</th>
                  <th className="px-3 py-2 text-left font-semibold">Description</th>
                  <th className="px-3 py-2 text-right font-semibold">Charge</th>
                  <th className="px-3 py-2 text-right font-semibold">Credit</th>
                  <th className="px-3 py-2 text-right font-semibold">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ledger.map((r) => {
                  return (
                    <tr key={r.desc} className="h-9">
                      <td className="px-3 whitespace-nowrap text-muted-foreground tabular-nums">{fmt.date(r.date, "data", { day: "2-digit", month: "short" })}</td>
                      <td className="max-w-40 truncate px-3">{r.desc}</td>
                      <td className="px-3 num">{r.debit ? fmt.money(r.debit) : ""}</td>
                      <td className="px-3 text-success num">{r.credit ? fmt.money(r.credit) : ""}</td>
                      <td className="px-3 font-semibold num">{fmt.money(r.balance)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DigitWidthCheck />
          <p className="text-xs text-muted-foreground">
            Current UI: <Badge variant="outline">{lang === "bn" ? "বাংলা" : "English"}</Badge> — switch BN/EN in the header to compare.
          </p>
        </div>
      </div>
    </Section>
  );
}

function Setting({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span>{label}</span>
      <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(v) => v && onChange(v)}>
        {options.map(([v, l]) => (
          <ToggleGroupItem key={v} value={v} className="px-2.5 text-xs tabular-nums">
            {l}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/** Measures rendered digit advance widths after fonts load — the check promised in Phase 1. */
function DigitWidthCheck() {
  const latn = useRef<HTMLDivElement>(null);
  const beng = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ latn: number; beng: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const spread = (el: HTMLDivElement | null) => {
      const w = [...(el?.children ?? [])].map((c) => c.getBoundingClientRect().width);
      return w.length ? Math.max(...w) - Math.min(...w) : 0;
    };
    document.fonts.ready.then(() => {
      if (!cancelled) setResult({ latn: spread(latn.current), beng: spread(beng.current) });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const row = (ref: React.RefObject<HTMLDivElement | null>, digits: string, label: string, spreadPx?: number) => (
    <div className="flex items-center gap-3">
      <span className="w-28 text-xs text-muted-foreground">{label}</span>
      <div ref={ref} className="flex font-medium tabular-nums" aria-hidden>
        {[...digits].map((d, i) => (
          <span key={i} className="inline-block bg-highlight/15 px-0 outline outline-highlight/30">
            {d}
          </span>
        ))}
      </div>
      {spreadPx !== undefined && (
        <Badge variant={spreadPx < 0.5 ? "success" : "warning"} className="ml-auto">
          {spreadPx < 0.5 ? "equal width" : `±${spreadPx.toFixed(1)}px — use fixed cells`}
        </Badge>
      )}
    </div>
  );

  return (
    <div className="space-y-2 rounded-xl border bg-card p-4 text-lg">
      <p className="text-sm font-medium">Digit width check (tabular-nums, measured live)</p>
      {row(latn, "0123456789", "Inter (Latin)", result?.latn)}
      {row(beng, "০১২৩৪৫৬৭৮৯", "Noto (Bengali)", result?.beng)}
    </div>
  );
}
