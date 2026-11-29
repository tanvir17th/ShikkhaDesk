"use client";

import { useMemo, useState } from "react";
import { createColumnHelper } from "@tanstack/react-table";
import { ArrowUpCircle, Download, FileClock, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type DataTableColumn, type DataTableFeatures, type Density } from "@/components/data-table/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { CLASS_OPTIONS, MOCK_STUDENTS, STATUS_OPTIONS, type MockStudent, type StudentStatus } from "@/lib/mock/students";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";

const STATUS_VARIANT: Record<StudentStatus, "success" | "info" | "warning" | "muted" | "destructive"> = {
  active: "success",
  applicant: "info",
  transferred: "warning",
  graduated: "muted",
  withdrawn: "destructive",
};

const col = createColumnHelper<DataTableFeatures, MockStudent>();

export function StudentsTable({ defaultDensity, state }: { defaultDensity: Density; state: "ready" | "loading" | "error" }) {
  const { fmt, lang } = useTenantPreview();

  const columns = useMemo<DataTableColumn<MockStudent>[]>(
    () => [
      col.accessor((r) => r.name[lang], {
        id: "name",
        header: "Student",
        enableHiding: false,
        cell: (c) => (
          <div className="leading-tight">
            <span className="font-medium">{c.getValue()}</span>
            <span className="block font-mono text-[11px] text-muted-foreground">{c.row.original.studentId}</span>
          </div>
        ),
      }),
      col.accessor("className", { header: "Class", filterFn: "facet" }),
      col.accessor("section", { header: "Section" }),
      col.accessor("roll", { header: "Roll", meta: { numeric: true }, cell: (c) => fmt.number(c.getValue()) }),
      col.accessor("guardianPhone", { header: "Guardian phone", cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
      col.accessor("attendancePct", {
        header: "Attendance",
        meta: { numeric: true },
        cell: (c) => <span className={c.getValue() < 0.75 ? "font-semibold text-destructive" : ""}>{fmt.percent(c.getValue())}</span>,
      }),
      col.accessor("duesMinor", {
        header: "Dues",
        meta: { numeric: true },
        cell: (c) => (c.getValue() === 0 ? <span className="text-muted-foreground">—</span> : fmt.money(c.getValue())),
      }),
      col.accessor("status", {
        header: "Status",
        filterFn: "facet",
        cell: (c) => <Badge variant={STATUS_VARIANT[c.getValue() as StudentStatus]} className="capitalize">{c.getValue()}</Badge>,
      }),
    ] as DataTableColumn<MockStudent>[],
    [fmt, lang],
  );

  return (
    <DataTable
      data={MOCK_STUDENTS}
      columns={columns}
      getRowId={(r) => r.id}
      stickyColumnId="name"
      searchPlaceholder="Search name or student ID…"
      defaultDensity={defaultDensity}
      state={state}
      facets={[
        { columnId: "className", label: "Class", options: CLASS_OPTIONS.map((c) => ({ value: c, label: c })) },
        { columnId: "status", label: "Status", options: STATUS_OPTIONS.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) })) },
      ]}
      toolbarActions={(count) => <ExportDialog count={count} />}
      bulkActions={(sel, clear) => (
        <>
          <Button size="sm" variant="outline" className="bg-card" onClick={() => { toast.success(`Promotion wizard opened for ${sel.count} students`); clear(); }}>
            <ArrowUpCircle /> Promote
          </Button>
          <Button size="sm" variant="outline" className="bg-card" onClick={() => toast.success(`Notice drafted to ${sel.count} guardians`)}>
            <Megaphone /> Send notice
          </Button>
          <ExportDialog count={sel.count} selection />
        </>
      )}
      renderCard={(row) => {
        const s = row.original;
        return (
          <div className="space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium leading-tight">{s.name[lang]}</p>
              <Badge variant={STATUS_VARIANT[s.status]} className="capitalize">{s.status}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {s.className}-{s.section} · Roll {fmt.number(s.roll)} · <span className="font-mono">{s.studentId}</span>
            </p>
            <p className="flex gap-3 text-xs tabular-nums">
              <span>Att. {fmt.percent(s.attendancePct)}</span>
              {s.duesMinor > 0 && <span className="text-warning">Dues {fmt.money(s.duesMinor)}</span>}
            </p>
          </div>
        );
      }}
    />
  );
}

/** FR-081/082: exports reuse the on-screen filters and are always audited. */
function ExportDialog({ count, selection }: { count: number; selection?: boolean }) {
  const { fmt } = useTenantPreview();
  const [format, setFormat] = useState("csv");
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className={selection ? "bg-card" : undefined}>
          <Download /> Export
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Export students</DialogTitle>
          <DialogDescription>
            {selection ? "Selected" : "All rows matching the current filters"}: <strong className="tabular-nums">{fmt.number(count)}</strong> students. Columns follow your current view.
          </DialogDescription>
        </DialogHeader>
        <RadioGroup value={format} onValueChange={setFormat} className="gap-2">
          {([["csv", "CSV (spreadsheet)"], ["pdf", "PDF (printable)"]] as const).map(([v, l]) => (
            <Label key={v} htmlFor={`fmt-${v}`} className="flex items-center gap-3 rounded-lg border p-3 font-normal has-data-[state=checked]:border-primary has-data-[state=checked]:bg-secondary">
              <RadioGroupItem id={`fmt-${v}`} value={v} /> {l}
            </Label>
          ))}
        </RadioGroup>
        <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
          <FileClock className="mt-0.5 size-3.5 shrink-0" />
          Exports contain personal data. This download is recorded in the audit log with your name, the filters used and the row count.
          Large exports are prepared in the background and delivered as an expiring link.
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button onClick={() => toast.success(`Export queued — ${fmt.number(count)} rows (${format.toUpperCase()})`, { description: "You’ll get a notification when the link is ready." })}>
              Export {fmt.number(count)} rows
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
