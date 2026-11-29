"use client";

import { useState } from "react";
import { contrastRatio, normalizeHex, TENANT_OVERRIDABLE_TOKENS } from "@shikkhadesk/ui-tokens";
import { ImagePlus, Lock, RotateCcw, Sparkles } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { cn } from "@/lib/utils";
import { Section, SubHeading } from "./section";

const PRESETS = [
  { hex: "#1B7F4C", label: "School green" },
  { hex: "#8B1E3F", label: "Maroon" },
  { hex: "#E0A800", label: "Gold (adjusted)" },
  { hex: "#54A8F5", label: "Sky (adjusted)" },
  { hex: "#7C3AED", label: "Violet" },
];

const RESERVED = new Set(["www", "app", "api", "admin", "platform", "status", "help", "docs", "mail", "static", "cdn", "auth"]);
function subdomainError(s: string) {
  if (s.length < 3 || s.length > 30) return "3–30 characters";
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(s)) return "Lowercase letters, digits and inner hyphens only";
  if (RESERVED.has(s)) return "This name is reserved";
  return null;
}

export function TenantBrandingSection() {
  const { accent, accentResult, setAccent, logoUrl, setLogoUrl, subdomain, setSubdomain } = useTenantPreview();
  const [draft, setDraft] = useState(accent ?? "#1B7F4C");
  const subErr = subdomainError(subdomain);

  return (
    <Section
      id="branding"
      eyebrow="02 · White-label"
      title="Tenant branding"
      description={
        <>
          Tenants may set a <strong>logo</strong>, one <strong>accent color</strong> and a <strong>subdomain</strong>. The accent is moved in OKLCH lightness
          (hue kept) until every pairing it touches passes AA in both modes. Surfaces, text and status colors are locked. Apply a color below — the
          whole page re-themes, the SaaS console in the shell preview does not.
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="space-y-5 rounded-xl border bg-card p-5">
          <div className="space-y-2">
            <Label htmlFor="accent-hex">Accent color</Label>
            <div className="flex gap-2">
              <input
                type="color"
                aria-label="Pick accent"
                value={normalizeHex(draft) ?? "#000000"}
                onChange={(e) => setDraft(e.target.value.toUpperCase())}
                className="h-9 w-12 cursor-pointer rounded-md border border-input bg-card p-1"
              />
              <Input id="accent-hex" value={draft} onChange={(e) => setDraft(e.target.value)} className="h-9 font-mono" aria-invalid={!normalizeHex(draft)} />
              <Button onClick={() => normalizeHex(draft) && setAccent(normalizeHex(draft))} disabled={!normalizeHex(draft)}>
                Apply
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.hex}
                  onClick={() => {
                    setDraft(p.hex);
                    setAccent(p.hex);
                  }}
                  className="flex items-center gap-1.5 rounded-full border bg-card py-0.5 pr-2.5 pl-0.5 text-xs hover:bg-accent"
                >
                  <span className="size-5 rounded-full" style={{ background: p.hex }} /> {p.label}
                </button>
              ))}
            </div>
            {accent && (
              <Button variant="ghost" size="sm" onClick={() => setAccent(null)}>
                <RotateCcw /> Reset to ShikkhaDesk default
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <Label>Logo</Label>
            <div className="flex items-center gap-3">
              <div className="flex size-14 items-center justify-center rounded-lg border bg-background">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local preview of an uploaded file
                  <img src={logoUrl} alt="Tenant logo preview" className="size-11 object-contain" />
                ) : (
                  <LogoMark className="size-10" />
                )}
              </div>
              <Button variant="outline" size="sm" asChild>
                <label tabIndex={0}>
                  <ImagePlus /> Upload
                  <input
                    type="file"
                    accept="image/png,image/svg+xml,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setLogoUrl(URL.createObjectURL(f));
                    }}
                  />
                </label>
              </Button>
              {logoUrl && (
                <Button variant="ghost" size="sm" onClick={() => setLogoUrl(null)}>
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">SVG or PNG, square, transparent background. Shown in sidebar, login, receipts and result PDFs.</p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="subdomain">Subdomain</Label>
            <div className="flex items-center overflow-hidden rounded-lg border border-input focus-within:ring-3 focus-within:ring-ring/50">
              <input
                id="subdomain"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value.toLowerCase())}
                aria-invalid={!!subErr}
                aria-describedby="subdomain-hint"
                className="h-9 min-w-0 flex-1 bg-transparent px-2.5 font-mono text-sm outline-none"
              />
              <span className="border-l bg-muted px-2.5 py-2 font-mono text-xs text-muted-foreground">.shikkhadesk.com</span>
            </div>
            <p id="subdomain-hint" className={cn("text-xs", subErr ? "text-destructive" : "text-muted-foreground")}>
              {subErr ?? `https://${subdomain}.shikkhadesk.com — resolves tenant before login; membership still checked after.`}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {accentResult ? (
            <>
              <div className="rounded-xl border bg-card p-5">
                <div className="mb-3 flex items-center gap-2">
                  <Sparkles className="size-4 text-primary" />
                  <p className="font-medium">Derived from {accentResult.input}</p>
                </div>
                {accentResult.adjustments.length ? (
                  <ul className="mb-4 space-y-1 text-sm text-warning-subtle-foreground">
                    {accentResult.adjustments.map((a) => (
                      <li key={a} className="rounded-md bg-warning-subtle px-3 py-1.5">
                        {a}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mb-4 rounded-md bg-success-subtle px-3 py-1.5 text-sm text-success-subtle-foreground">Passes AA in both modes as supplied — no adjustment.</p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  {(["light", "dark"] as const).map((m) => {
                    const tk = accentResult[m];
                    return (
                      <div key={m} className={cn(m, "space-y-2 rounded-lg border bg-background p-3")}>
                        <p className="text-xs font-semibold text-muted-foreground uppercase">{m}</p>
                        <div className="flex gap-2">
                          <Button size="sm">Primary</Button>
                          <Button size="sm" variant="secondary">Secondary</Button>
                          <Button size="sm" variant="link">Link</Button>
                        </div>
                        <p className="font-mono text-xs text-muted-foreground">
                          {tk.primary} · {contrastRatio(tk["primary-foreground"], tk.primary).toFixed(2)}:1
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="flex h-full min-h-40 items-center justify-center rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              Using the ShikkhaDesk default theme. Pick an accent to preview a tenant.
            </div>
          )}
          <div className="rounded-xl border bg-card p-5">
            <SubHeading>Override contract</SubHeading>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-sm font-medium">Tenant may change</p>
                <div className="flex flex-wrap gap-1">
                  {TENANT_OVERRIDABLE_TOKENS.map((t) => (
                    <Badge key={t} variant="secondary" className="font-mono">{t}</Badge>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1.5 flex items-center gap-1 text-sm font-medium">
                  <Lock className="size-3.5" /> Locked
                </p>
                <div className="flex flex-wrap gap-1">
                  {["background", "card", "foreground", "muted-foreground", "border", "input", "success", "warning", "destructive", "info"].map((t) => (
                    <Badge key={t} variant="muted" className="font-mono">{t}</Badge>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
