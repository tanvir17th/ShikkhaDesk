"use client";

import { useState } from "react";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { AppShell } from "@/components/shell/app-shell";
import type { Persona } from "@/components/shell/nav-config";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { AdminDashboard } from "@/components/workspaces/admin-dashboard";
import { PlatformHome } from "@/components/workspaces/platform-home";
import { PortalHome } from "@/components/workspaces/portal-home";
import { TeacherAttendance } from "@/components/workspaces/teacher-attendance";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { Section } from "./section";

type Frame = "desktop" | "tablet" | "phone";
const FRAME_W: Record<Frame, string> = { desktop: "100%", tablet: "820px", phone: "390px" };

const PERSONAS: { id: Persona; label: string; frame: Frame; href: string; note: string }[] = [
  { id: "platform", label: "SaaS Super Admin", frame: "desktop", href: "/platform/tenants", note: "/platform route group · fixed ShikkhaDesk theme · stripe + support-session banner (FR-088) · no tenant/AY switchers." },
  { id: "admin", label: "Institution Admin", frame: "desktop", href: "/dashboard", note: "Full sidebar by permission · tenant + institution/campus switchers auto-hide · AY in URL; past year shows read-only banner." },
  { id: "teacher", label: "Teacher", frame: "phone", href: "/attendance/take", note: "Phone: bottom tabs, 56px rows, sticky submit. Wider frames promote the same nav to a rail / sidebar." },
  { id: "portal", label: "Guardian portal", frame: "phone", href: "/portal", note: "Card-based, child switcher, only linked students (FR-076). Bottom tabs on phone, centered column on desktop." },
];

export function ShellSection() {
  const { multiTenantUser, setMultiTenantUser, multiInstitution, setMultiInstitution } = useTenantPreview();
  const [persona, setPersona] = useState<Persona>("admin");
  const meta = PERSONAS.find((p) => p.id === persona)!;
  const [frame, setFrame] = useState<Frame>(meta.frame);

  return (
    <Section
      id="shell"
      eyebrow="04 · Information architecture"
      title="One shell, four experiences"
      description="The same AppShell responds to its own width via container queries — full sidebar ≥ 64rem, icon rail ≥ 42rem, bottom tabs or a drawer below. Navigation is computed from permissions, not role names."
    >
      <div className="flex flex-wrap items-center gap-3">
        <Tabs
          value={persona}
          onValueChange={(v) => {
            const p = PERSONAS.find((x) => x.id === v)!;
            setPersona(p.id);
            setFrame(p.frame);
          }}
        >
          <TabsList>
            {PERSONAS.map((p) => (
              <TabsTrigger key={p.id} value={p.id}>
                {p.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <ToggleGroup type="single" variant="outline" size="sm" value={frame} onValueChange={(v) => v && setFrame(v as Frame)} aria-label="Frame width">
          <ToggleGroupItem value="desktop" aria-label="Desktop width"><Monitor /></ToggleGroupItem>
          <ToggleGroupItem value="tablet" aria-label="Tablet width"><Tablet /></ToggleGroupItem>
          <ToggleGroupItem value="phone" aria-label="Phone width"><Smartphone /></ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex flex-wrap gap-4 text-sm">
          <Label className="font-normal">
            <Switch checked={multiTenantUser} onCheckedChange={setMultiTenantUser} /> User has 2+ tenants
          </Label>
          <Label className="font-normal">
            <Switch checked={multiInstitution} onCheckedChange={setMultiInstitution} /> Tenant has 2+ institutions/campuses
          </Label>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">{meta.note}</p>

      <div className="rounded-2xl border bg-surface-muted p-3 sm:p-6">
        <div
          className={frame === "phone" ? "mx-auto overflow-hidden rounded-[2rem] border-8 border-foreground/85 shadow-xl" : "mx-auto overflow-hidden rounded-xl border shadow-lg"}
          style={{ width: FRAME_W[frame], maxWidth: "100%", height: frame === "phone" ? 780 : 660 }}
        >
          <AppShell key={persona} persona={persona} activeHref={meta.href}>
            {persona === "platform" && <PlatformHome />}
            {persona === "admin" && <AdminDashboard />}
            {persona === "teacher" && <TeacherAttendance />}
            {persona === "portal" && <PortalHome />}
          </AppShell>
        </div>
      </div>
    </Section>
  );
}
