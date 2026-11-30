"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ASSIGNMENT_ROLE } from "@shikkhadesk/shared";
import { StaffStatusBadge } from "@/components/app/badges";
import { ErrorBlock, Field, LoadingBlock, PageBody, Section, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/client/api";
import { localName, useClasses, useYears } from "@/lib/client/refs";
import { useCan } from "@/lib/client/session";
import type { Assignment, Employee } from "@/lib/client/types";
import { StaffAccount } from "./staff-account";
import { StaffActions } from "./staff-actions";
import { useToday } from "@/lib/client/today";

export function StaffProfile({ employeeId }: { employeeId: string }) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const can = useCan();
  const q = useQuery({ queryKey: ["staff-member", employeeId], queryFn: () => api<Employee>(`tenant/staff/${employeeId}`) });
  if (q.isLoading) return <LoadingBlock rows={8} />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const e = q.data;
  const assignments = e.teacher?.assignments ?? [];

  return (
    <>
      <div className="flex flex-wrap items-start gap-4 px-4 pt-6 pb-4 lg:px-8">
        <Button variant="ghost" size="icon" asChild aria-label={tc("back")}>
          <Link href="/staff"><ArrowLeft /></Link>
        </Button>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold">{e.fullName}</h1>
            <StaffStatusBadge status={e.status} />
          </div>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{e.employeeNo}</span> · {e.designation} · {e.campus.name}
            {e.department && ` · ${e.department.name}`}
          </p>
        </div>
        {can("staff.manage") && <StaffActions e={e} />}
      </div>
      <PageBody>
        {can("member.read") && <StaffAccount e={e} />}
        <div className="grid gap-4 lg:grid-cols-3">
          <Section title={t("details")}>
            <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 p-4 text-sm">
              <dt className="text-muted-foreground">{tc("phone")}</dt><dd className="font-mono">{e.phone}</dd>
              <dt className="text-muted-foreground">{tc("email")}</dt><dd className="truncate">{e.email ?? "—"}</dd>
              <dt className="text-muted-foreground">{t("joinDate")}</dt><dd>{e.joinDate}</dd>
              <dt className="text-muted-foreground">{t("employmentType")}</dt><dd>{t(`types.${e.employmentType as "PERMANENT"}`)}</dd>
              <dt className="text-muted-foreground">{t("specialization")}</dt><dd>{e.teacher?.specialization ?? "—"}</dd>
              <dt className="text-muted-foreground">{t("qualification")}</dt><dd>{e.teacher?.qualification ?? "—"}</dd>
            </dl>
          </Section>
          <div className="lg:col-span-2">
            <Section title={t("assignments")} actions={e.teacher && can("staff.manage") && e.status === "ACTIVE" && <AssignDialog teacherId={e.teacher.id} employeeId={e.id} />}>
              {!e.teacher ? (
                <p className="p-6 text-center text-sm text-muted-foreground">{t("notTeacher")}</p>
              ) : !assignments.length ? (
                <p className="p-6 text-center text-sm text-muted-foreground">{t("noAssignments")}</p>
              ) : (
                <ul className="divide-y">
                  {assignments.map((a) => (
                    <AssignmentRow key={a.id} a={a} employeeId={e.id} canManage={can("staff.manage")} />
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </div>
      </PageBody>
    </>
  );
}

function AssignmentRow({ a, employeeId, canManage }: { a: Assignment; employeeId: string; canManage: boolean }) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const today = useToday();
  const [picked, setTo] = useState("");
  const to = picked || today;
  const end = useMutation({
    mutationFn: () => api(`tenant/teacher-assignments/${a.id}/end`, { method: "POST", body: { effectiveTo: to } }),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["staff-member", employeeId] });
    },
    onError: toastError,
  });
  const ongoing = !a.effectiveTo;
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
      <Badge variant={a.role === "CLASS_TEACHER" ? "default" : "secondary"}>{t(`roles.${a.role}`)}</Badge>
      <span className="min-w-0 flex-1">
        {a.section.class.name} · {a.section.name}
        {a.subject && <span className="text-muted-foreground"> · {a.subject.name}</span>}
        <span className="block text-xs text-muted-foreground">
          {a.academicYear.name} · {a.effectiveFrom} → {a.effectiveTo ?? t("ongoing")}
        </span>
      </span>
      {ongoing && canManage && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild><Button size="sm" variant="ghost">{t("end")}</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>{t("endAssignment")}</DialogTitle></DialogHeader>
            <Field id="to" label={tc("endDate")}><Input id="to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
              <Button onClick={() => end.mutate()} disabled={end.isPending}>{tc("save")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </li>
  );
}

/** FR-040: overlaps are rejected by the database; the error explains which constraint. */
function AssignDialog({ teacherId, employeeId }: { teacherId: string; employeeId: string }) {
  const t = useTranslations("staff");
  const ts = useTranslations("students");
  const tc = useTranslations("common");
  const lang = useLocale();
  const qc = useQueryClient();
  const years = useYears();
  const classes = useClasses();
  const [open, setOpen] = useState(false);
  const current = years.data?.find((y) => y.isCurrent);
  const [v, setV] = useState({ academicYearId: "", classId: "", sectionId: "", subjectId: "", role: "SUBJECT_TEACHER", effectiveFrom: "" });
  const yearId = v.academicYearId || current?.id || "";
  const year = years.data?.find((y) => y.id === yearId);
  const klass = useMemo(() => classes.data?.find((c) => c.id === v.classId), [classes.data, v.classId]);
  const m = useMutation({
    mutationFn: () =>
      api("tenant/teacher-assignments", {
        method: "POST",
        body: { teacherId, academicYearId: yearId, sectionId: v.sectionId, subjectId: v.role === "SUBJECT_TEACHER" ? v.subjectId : null, role: v.role, effectiveFrom: v.effectiveFrom || year?.startDate },
      }),
    onSuccess: () => {
      toast.success(tc("saved"));
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["staff-member", employeeId] });
    },
    onError: toastError,
  });
  const sel = (id: string, label: string, value: string, onChange: (x: string) => void, options: [string, string][], disabled = false) => (
    <Field id={id} label={label} required>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
        <SelectContent>{options.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Plus /> {t("addAssignment")}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("addAssignment")}</DialogTitle>
          <DialogDescription>{year && `${year.name}: ${year.startDate} → ${year.endDate}`}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          {sel("a-role", t("role"), v.role, (x) => setV({ ...v, role: x }), ASSIGNMENT_ROLE.map((r) => [r, t(`roles.${r}`)]))}
          {sel("a-year", t("year"), yearId, (x) => setV({ ...v, academicYearId: x }), years.data?.map((y) => [y.id, y.name]) ?? [])}
          {sel("a-class", ts("class"), v.classId, (x) => setV({ ...v, classId: x, sectionId: "", subjectId: "" }), classes.data?.map((c) => [c.id, localName(lang, c)]) ?? [])}
          {sel("a-section", ts("section"), v.sectionId, (x) => setV({ ...v, sectionId: x }), klass?.sections.map((s) => [s.id, `${s.name} · ${s.campus.name}`]) ?? [], !klass)}
          {v.role === "SUBJECT_TEACHER" && sel("a-subject", t("subject"), v.subjectId, (x) => setV({ ...v, subjectId: x }), klass?.subjects.map((s) => [s.subject.id, localName(lang, s.subject)]) ?? [], !klass)}
          <Field id="a-from" label={tc("startDate")}>
            <Input id="a-from" type="date" value={v.effectiveFrom || year?.startDate || ""} min={year?.startDate} max={year?.endDate} onChange={(e) => setV({ ...v, effectiveFrom: e.target.value })} />
          </Field>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={!v.sectionId || (v.role === "SUBJECT_TEACHER" && !v.subjectId) || m.isPending}>{t("addAssignment")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
