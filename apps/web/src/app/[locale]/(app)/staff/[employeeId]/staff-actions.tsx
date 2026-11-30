"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EMPLOYMENT_TYPE, employeeUpdateSchema, type EmploymentStatus } from "@shikkhadesk/shared";
import { Field, toastError } from "@/components/app/page";
import { ReasonDialog } from "@/components/patterns/confirm-dialogs";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { api } from "@/lib/client/api";
import { useZodForm } from "@/lib/client/form";
import { useDepartments } from "@/lib/client/refs";
import { useInstitutionId } from "@/lib/client/session";
import type { Employee } from "@/lib/client/types";

const refresh = (qc: ReturnType<typeof useQueryClient>, id: string) => {
  for (const key of [["staff-member", id], ["staff-account", id], ["staff"]]) void qc.invalidateQueries({ queryKey: key });
};
/** Choices in the menu; the other historical statuses stay valid through the API. */
const MENU: EmploymentStatus[] = ["ACTIVE", "ON_LEAVE", "SUSPENDED", "RESIGNED", "ARCHIVED"];

export function StaffActions({ e }: { e: Employee }) {
  const t = useTranslations("staff");
  const qc = useQueryClient();
  const [to, setTo] = useState<EmploymentStatus | null>(null);
  const change = useMutation({
    mutationFn: (v: { status: EmploymentStatus; reason: string }) => api<{ loginSuspended: boolean }>(`tenant/staff/${e.id}/status`, { method: "POST", body: v }),
    onSuccess: (r) => {
      toast.success(t("statusChanged"), r.loginSuspended ? { description: t("account.loginSuspended") } : undefined);
      refresh(qc, e.id);
    },
    onError: toastError,
  });
  return (
    <div className="flex gap-2">
      <EditStaff key={JSON.stringify(e)} e={e} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="sm">{t("statusMenu")} <ChevronDown /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {MENU.filter((s) => s !== e.status).map((s) => <DropdownMenuItem key={s} variant={s === "ARCHIVED" || s === "SUSPENDED" ? "destructive" : "default"} onSelect={() => setTo(s)}>{t(`statuses.${s}`)}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <ReasonDialog
        open={!!to}
        onOpenChange={(o) => !o && setTo(null)}
        title={to ? t("confirmStatus", { name: e.fullName, status: t(`statuses.${to}`) }) : ""}
        description={to ? t(`statusImpact.${to as "ACTIVE"}`) : ""}
        actionLabel={t("applyStatus")}
        onConfirm={(reason) => {
          if (to) change.mutate({ status: to, reason });
          setTo(null);
        }}
      />
    </div>
  );
}

function EditStaff({ e }: { e: Employee }) {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const { institutions } = useInstitutionId();
  const departments = useDepartments();
  const [open, setOpen] = useState(false);
  const initial = {
    fullName: e.fullName, fullNameBn: e.fullNameBn, designation: e.designation, phone: e.phone, email: e.email, campusId: e.campus.id, departmentId: e.department?.id ?? null,
    employmentType: e.employmentType as "PERMANENT", joinDate: e.joinDate, isTeacher: !!e.teacher, specialization: e.teacher?.specialization ?? null, qualification: e.teacher?.qualification ?? null,
  };
  const form = useZodForm(employeeUpdateSchema, initial);
  const m = useMutation({
    mutationFn: (body: unknown) => api(`tenant/staff/${e.id}`, { method: "PATCH", body }),
    onSuccess: () => {
      toast.success(tc("saved"));
      setOpen(false);
      refresh(qc, e.id);
    },
    onError: (err) => {
      form.applyServerError(err);
      toastError(err);
    },
  });
  const text = (k: "fullName" | "fullNameBn" | "designation" | "phone" | "email" | "joinDate" | "specialization" | "qualification", label: string, props: React.ComponentProps<"input"> = {}) => (
    <Field id={`e-${k}`} label={label} error={form.errors[k]}>
      <Input id={`e-${k}`} name={k} value={form.values[k] ?? ""} aria-invalid={!!form.errors[k]} onChange={(x) => form.set(k, (x.target.value || (["email", "fullNameBn", "specialization", "qualification"].includes(k) ? null : "")) as string)} {...props} />
    </Field>
  );
  const pick = (id: string, label: string, value: string, onChange: (v: string) => void, options: [string, string][], error?: string) => (
    <Field id={id} label={label} error={error}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
        <SelectContent>{options.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button variant="outline" size="sm"><Pencil /> {t("editDetails")}</Button></SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>{t("editDetails")}</SheetTitle><SheetDescription>{e.employeeNo} · {t("editHint")}</SheetDescription></SheetHeader>
        <form
          noValidate
          className="space-y-4 px-4 pb-6"
          onSubmit={(x) => {
            x.preventDefault();
            const data = form.validate();
            if (!data) return;
            // Send only what changed: the audit entry then names exactly those fields.
            const was = initial as Record<string, unknown>;
            const changed = Object.fromEntries(Object.entries(data).filter(([k, v]) => (v ?? null) !== (was[k] ?? null)));
            if (Object.keys(changed).length) m.mutate(changed);
            else setOpen(false);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {text("fullName", tc("name"))}
            {text("fullNameBn", tc("nameBn"), { lang: "bn" })}
            {text("phone", tc("phone"), { inputMode: "tel" })}
            {text("email", tc("email"), { type: "email" })}
            {text("designation", t("designation"))}
            {pick("e-dept", t("department"), form.values.departmentId ?? "none", (v) => form.set("departmentId", v === "none" ? null : v), [["none", "—"], ...(departments.data?.map((d) => [d.id, d.name] as [string, string]) ?? [])], form.errors.departmentId)}
            {pick("e-campus", t("campus"), form.values.campusId ?? "", (v) => form.set("campusId", v), institutions.flatMap((i) => i.campuses.map((c) => [c.id, c.name] as [string, string])), form.errors.campusId)}
            {pick("e-type", t("employmentType"), form.values.employmentType ?? "PERMANENT", (v) => form.set("employmentType", v as "PERMANENT"), EMPLOYMENT_TYPE.map((x) => [x, t(`types.${x}`)]))}
            {text("joinDate", t("joinDate"), { type: "date" })}
          </div>
          <Label className="font-normal"><Switch checked={!!form.values.isTeacher} onCheckedChange={(v) => form.set("isTeacher", v)} /> {t("isTeacher")}</Label>
          {form.values.isTeacher && <div className="grid gap-4 sm:grid-cols-2">{text("specialization", t("specialization"))}{text("qualification", t("qualification"))}</div>}
          <Button type="submit" className="w-full" disabled={m.isPending}>{m.isPending ? tc("saving") : tc("save")}</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
