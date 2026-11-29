"use client";

import { useState } from "react";
import { Archive, PencilLine } from "lucide-react";
import { toast } from "sonner";
import type { Density } from "@/components/data-table/data-table";
import { ConfirmDialog, CriticalConfirmDialog, ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { AdmissionWizard } from "@/components/workspaces/admission-wizard";
import { MarkEntryGrid } from "@/components/workspaces/mark-entry";
import { StudentsTable } from "@/components/workspaces/students-table";
import { STATUS_STYLE, type AttendanceStatus } from "@/components/workspaces/teacher-attendance";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";
import { Section, SubHeading } from "./section";

/** Approved default density per role; users can override from the table toolbar. */
const ROLE_DENSITY: Record<string, Density> = {
  "Institution Admin": "compact",
  Accountant: "compact",
  "Exam Controller": "compact",
  Teacher: "comfortable",
  "Student / Guardian": "comfortable",
};

export function TablesSection() {
  const [role, setRole] = useState("Institution Admin");
  const [state, setState] = useState<"ready" | "loading" | "error">("ready");
  return (
    <Section
      id="tables"
      eyebrow="05 · Data"
      title="High-density data table"
      description="Search + facet chips, sticky header and identity column, density toggle, column chooser, bulk bar with explicit “select all matching”, audited export, server-style pagination. Below 42rem the same rows render as cards."
    >
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Label className="font-normal">
          Viewing as
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger size="sm" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.keys(ROLE_DENSITY).map((r) => (
                <SelectItem key={r} value={r}>
                  {r} · {ROLE_DENSITY[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Label>
        <ToggleGroup type="single" variant="outline" size="sm" value={state} onValueChange={(v) => v && setState(v as typeof state)} aria-label="Demo state">
          <ToggleGroupItem value="ready">Data</ToggleGroupItem>
          <ToggleGroupItem value="loading">Loading</ToggleGroupItem>
          <ToggleGroupItem value="error">Error</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <StudentsTable key={role} defaultDensity={ROLE_DENSITY[role]!} state={state} />
    </Section>
  );
}

export function EntrySection() {
  return (
    <Section
      id="entry"
      eyebrow="06 · Fast entry"
      title="Mark entry grid"
      description="Spreadsheet keyboard model, numeric keypad on mobile (inputmode=decimal), validation against component maximum as you type, AB for absent, autosave of valid cells only, grade computed from a versioned scale."
    >
      <MarkEntryGrid />
    </Section>
  );
}

export function FormsSection() {
  return (
    <Section
      id="forms"
      eyebrow="07 · Forms"
      title="Multi-step admission"
      description="Per-step schema validation with focus moved to the first error, server-side draft, guardian duplicate detection before a record is created, document checklist, and a review step with edit links."
    >
      <AdmissionWizard />
    </Section>
  );
}

export function DialogsSection() {
  const { fmt } = useTenantPreview();
  const wait = () => new Promise<void>((r) => setTimeout(r, 1100));
  return (
    <Section
      id="dialogs"
      eyebrow="08 · Safety"
      title="Three confirmation tiers"
      description="Friction scales with consequence. Tier 3 shows the concrete impact, requires a reason, makes the user type the record reference and carries an idempotency key so a double-click or retry can never act twice."
    >
      <div className="grid gap-4 md:grid-cols-3">
        <TierCard tier="1" title="Reversible" body="Archive a notice, deactivate an empty section.">
          <ConfirmDialog
            trigger={<Button variant="outline"><Archive /> Archive notice</Button>}
            title="Archive “Winter vacation notice”?"
            description="It will be hidden from portals. You can restore it from Archived notices."
            actionLabel="Archive notice"
            onConfirm={() => toast.success("Notice archived")}
          />
        </TierCard>
        <TierCard tier="2" title="Reason required" body="Attendance correction, concession, mark change before approval.">
          <ReasonDialog
            trigger={<Button variant="outline"><PencilLine /> Apply 25% concession</Button>}
            title="Apply 25% merit concession"
            description={<>Reduces Arif Hossain’s tuition by {fmt.money(87500)} per month from December 2026.</>}
            actionLabel="Apply concession"
            onConfirm={(r) => toast.success("Concession applied", { description: `Reason: ${r}` })}
          />
        </TierCard>
        <TierCard tier="3" title="Irreversible · financial · publication" body="Publish results, reverse a confirmed payment, issue a refund.">
          <div className="flex flex-col gap-2">
            <CriticalConfirmDialog
              tone="primary"
              trigger={<Button>Publish Class 9 results</Button>}
              title="Publish Half-Yearly results — Class 9"
              impact={[
                <>Publishes results for <strong>{fmt.number(342)} students</strong> across 3 sections</>,
                <>Visible to students and guardians <strong>immediately</strong>; {fmt.number(331)} guardians notified by SMS</>,
                <>After publication, changes require the correction workflow (FR-059)</>,
                <>Grading scale bd-gpa5 v2026.1 is frozen for these results</>,
              ]}
              confirmPhrase="PUBLISH"
              actionLabel={`Publish ${fmt.number(342)} results`}
              onConfirm={async ({ idempotencyKey }) => {
                await wait();
                toast.success("Results published", { description: `Request ${idempotencyKey.slice(0, 8)}` });
              }}
            />
            <CriticalConfirmDialog
              trigger={<Button variant="destructive">Reverse payment RCPT-0042</Button>}
              title={`Reverse ${fmt.money(1250000)} payment`}
              impact={[
                <>Creates a <strong>linked reversal</strong> of {fmt.money(1250000)} against receipt RCPT-0042</>,
                <>The original payment and receipt <strong>stay on record</strong> — nothing is deleted (BR-011)</>,
                <>Nusrat Rahman’s balance increases to {fmt.money(1600000)}</>,
                <>Refund to the payer is a separate step through the payment provider</>,
              ]}
              confirmPhrase="RCPT-0042"
              actionLabel={`Reverse ${fmt.money(1250000)}`}
              onConfirm={async ({ idempotencyKey }) => {
                await wait();
                toast.success("Reversal REV-0007 created", { description: `Linked to RCPT-0042 · request ${idempotencyKey.slice(0, 8)}` });
              }}
            />
          </div>
        </TierCard>
      </div>
    </Section>
  );
}

function TierCard({ tier, title, body, children }: { tier: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-5">
      <Badge variant={tier === "3" ? "destructive" : tier === "2" ? "warning" : "secondary"}>Tier {tier}</Badge>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
      <div className="mt-auto">{children}</div>
    </div>
  );
}

export function StatusSection() {
  const { t } = useTenantPreview();
  return (
    <Section id="status" eyebrow="09 · Domain status" title="Status language" description="Every status pairs a letter or word with its color, so it survives grayscale printing and color-vision differences (WCAG 1.4.1).">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <SubHeading>Attendance</SubHeading>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STATUS_STYLE) as AttendanceStatus[]).map((k) => (
              <span key={k} className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ring-1 ${STATUS_STYLE[k].chip}`}>
                <span className="font-mono">{k}</span> <span className="text-xs font-medium">{t(STATUS_STYLE[k].key)}</span>
              </span>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <SubHeading>Result workflow (FR-058)</SubHeading>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="muted">Draft</Badge>→<Badge variant="info">Reviewed</Badge>→<Badge variant="success">Approved</Badge>→<Badge>Published</Badge>
            <Badge variant="warning" className="ml-2">Correction pending</Badge>
          </div>
        </div>
        <div className="space-y-2">
          <SubHeading>Payments</SubHeading>
          <div className="flex flex-wrap gap-2">
            <Badge variant="warning">Pending verification</Badge>
            <Badge variant="success">Confirmed</Badge>
            <Badge variant="info">Partially allocated</Badge>
            <Badge variant="destructive">Reversed</Badge>
          </div>
        </div>
        <div className="space-y-2">
          <SubHeading>Buttons</SubHeading>
          <div className="flex flex-wrap gap-2">
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="destructive">Destructive</Button>
            <Button variant="destructive-solid">Destructive solid</Button>
            <Button variant="link">Link</Button>
          </div>
        </div>
      </div>
    </Section>
  );
}
