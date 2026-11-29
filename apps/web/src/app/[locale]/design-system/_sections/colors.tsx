"use client";

import { brand, contrastPairs, contrastRatio, tokensFor, wcagRating, type SemanticTokens, type ThemeMode } from "@shikkhadesk/ui-tokens";
import { Badge } from "@/components/ui/badge";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";
import { Section, SubHeading } from "./section";

const GROUPS: { title: string; tokens: [keyof SemanticTokens, keyof SemanticTokens | null][] }[] = [
  { title: "Surfaces", tokens: [["background", "foreground"], ["card", "card-foreground"], ["surface-muted", "muted-foreground"], ["surface-raised", "foreground"]] },
  { title: "Brand", tokens: [["primary", "primary-foreground"], ["primary-hover", "primary-foreground"], ["secondary", "secondary-foreground"], ["accent", "accent-foreground"], ["highlight", "highlight-foreground"]] },
  { title: "Lines", tokens: [["border", null], ["input", null], ["ring", null]] },
  {
    title: "Status",
    tokens: [
      ["success", "success-foreground"], ["success-subtle", "success-subtle-foreground"],
      ["warning", "warning-foreground"], ["warning-subtle", "warning-subtle-foreground"],
      ["destructive", "destructive-foreground"], ["destructive-subtle", "destructive-subtle-foreground"],
      ["info", "info-foreground"], ["info-subtle", "info-subtle-foreground"],
    ],
  },
];

export function ColorsSection() {
  const { accentResult } = useTenantPreview();
  return (
    <Section
      id="color"
      eyebrow="01 · Color"
      title="Semantic color tokens"
      description={
        <>
          One palette in <code className="font-mono text-sm">packages/ui-tokens</code> generates this page’s CSS and drives the contrast tests in CI. Deep Navy
          leads in light mode, Sky Blue leads in dark mode — each logo color is used only where it passes AA.
        </>
      }
    >
      <div className="space-y-2">
        <SubHeading>Brand scale</SubHeading>
        <div className="grid grid-cols-6 overflow-hidden rounded-xl border sm:grid-cols-11">
          {Object.entries(brand).map(([step, hex]) => {
            const onDark = contrastRatio("#FFFFFF", hex) >= 4.5;
            return (
              <div key={step} className="flex h-20 flex-col justify-end p-2 text-[11px] font-medium" style={{ background: hex, color: onDark ? "#FFFFFF" : "#0B1B2B" }}>
                <span>{step}</span>
                <span className="font-mono opacity-90">{hex}</span>
                {(step === "700" || step === "400") && <span className="font-semibold">logo</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {(["light", "dark"] as const).map((mode) => (
          <ThemePanel key={mode} mode={mode} tokens={tokensFor(mode, accentResult ?? undefined)} />
        ))}
      </div>
    </Section>
  );
}

function ThemePanel({ mode, tokens }: { mode: ThemeMode; tokens: SemanticTokens }) {
  return (
    // Scoped theme: `.light` / `.dark` re-declare every token for this subtree.
    <div className={cn(mode, "space-y-5 rounded-2xl border bg-background p-5 text-foreground")}>
      <div className="flex items-center justify-between">
        <p className="font-semibold capitalize">{mode} mode</p>
        <span className="font-mono text-xs text-muted-foreground">bg {tokens.background}</span>
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} className="space-y-2">
          <SubHeading>{g.title}</SubHeading>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {g.tokens.map(([bg, fg]) => (
              <div key={bg} className="overflow-hidden rounded-lg border bg-card text-xs">
                <div className="flex h-12 items-center justify-center font-semibold" style={{ background: `var(--${bg})`, color: fg ? `var(--${fg})` : undefined }}>
                  {fg ? "Aa ১২৩" : ""}
                </div>
                <div className="px-2 py-1.5">
                  <p className="truncate font-medium">{bg}</p>
                  <p className="font-mono text-muted-foreground">{tokens[bg]}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
      <ContrastTable tokens={tokens} />
    </div>
  );
}

function ContrastTable({ tokens }: { tokens: SemanticTokens }) {
  return (
    <details className="group rounded-lg border bg-card">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">WCAG 2.1 contrast checks ({contrastPairs.length} pairings)</summary>
      <table className="w-full text-xs">
        <thead className="text-muted-foreground">
          <tr className="border-y">
            <th className="px-3 py-1.5 text-left font-medium">Use</th>
            <th className="px-3 py-1.5 text-left font-medium">Sample</th>
            <th className="px-3 py-1.5 text-right font-medium">Ratio</th>
            <th className="px-3 py-1.5 text-right font-medium">Needs</th>
          </tr>
        </thead>
        <tbody>
          {contrastPairs.map((p) => {
            const ratio = contrastRatio(tokens[p.fg], tokens[p.bg]);
            const pass = ratio >= p.min;
            return (
              <tr key={`${p.fg}-${p.bg}`} className="border-b last:border-0">
                <td className="px-3 py-1.5">{p.use}</td>
                <td className="px-3 py-1.5">
                  <span className="rounded px-1.5 py-0.5 font-semibold" style={{ background: tokens[p.bg], color: tokens[p.fg], outline: `1px solid ${tokens.border}` }}>
                    Ag
                  </span>
                </td>
                <td className="px-3 py-1.5 num">{ratio.toFixed(2)}:1</td>
                <td className="px-3 py-1.5 text-right">
                  <Badge variant={pass ? "success" : "destructive"}>{pass ? (p.min === 3 ? "≥3 ✓" : wcagRating(ratio)) : `Fail <${p.min}`}</Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}
