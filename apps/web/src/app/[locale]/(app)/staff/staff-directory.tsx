"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { EMPLOYMENT_TYPE, employeeSchema } from "@shikkhadesk/shared";
import { StaffStatusBadge } from "@/components/app/badges";
import { Field, PageBody, PageHeader, toastError } from "@/components/app/page";
import { ServerTable, type Column } from "@/components/app/server-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useRouter } from "@/i18n/navigation";
import { api, qs } from "@/lib/client/api";
import { useZodForm } from "@/lib/client/form";
import { useDepartments } from "@/lib/client/refs";
import { useCan, useInstitutionId } from "@/lib/client/session";
import type { Employee, Paginated } from "@/lib/client/types";
import { useToday } from "@/lib/client/today";
import { useUrlState } from "@/lib/client/url-state";

const DEFAULTS = { q: "", campus: "", teachers: "", page: "1" };
const ANY = "__all";

/** FR-038: tenant-wide directory, narrowed by the API to the caller's campus/institution scope. */
export function StaffDirectory() {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const can = useCan();
  const router = useRouter();
  const url = useUrlState(DEFAULTS);
  const { institution } = useInstitutionId();
  const [search, setSearch] = useState(url.get("q"));
  useEffect(() => {
    const id = setTimeout(() => search !== url.get("q") && url.set({ q: search }), 300);
    return () => clearTimeout(id);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const page = Number(url.get("page"));
  const params = { q: url.get("q"), campusId: url.get("campus"), teachersOnly: url.get("teachers") || undefined, page, pageSize: 25 };
  const list = useQuery({
    queryKey: ["staff", params],
    queryFn: ({ signal }) => api<Paginated<Employee>>(`tenant/staff${qs(params)}`, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<Employee>[] = [
    {
      key: "name",
      header: tc("name"),
      cell: (e) => (
        <div className="leading-tight">
          <span className="font-medium">{e.fullName}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">{e.employeeNo}</span>
        </div>
      ),
    },
    { key: "designation", header: t("designation"), cell: (e) => e.designation },
    { key: "department", header: t("department"), hideBelow: "lg", cell: (e) => e.department?.name ?? "—" },
    { key: "campus", header: t("campus"), cell: (e) => e.campus.name },
    { key: "teacher", header: t("teacher"), cell: (e) => (e.teacher ? <Badge variant="info">{e.teacher.specialization ?? t("teacher")} · {e.teacher._count?.assignments ?? 0}</Badge> : "—") },
    { key: "phone", header: tc("phone"), hideBelow: "lg", cell: (e) => <span className="font-mono text-xs">{e.phone}</span> },
    { key: "status", header: tc("status"), cell: (e) => <StaffStatusBadge status={e.status} /> },
  ];

  return (
    <>
      <PageHeader title={t("title")} actions={can("staff.manage") && <AddStaffDialog />} />
      <PageBody>
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 border-b p-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("searchPlaceholder")} aria-label={tc("search")} className="h-9 pl-8" />
            </div>
            <Select value={url.get("campus") || ANY} onValueChange={(v) => url.set({ campus: v === ANY ? null : v })}>
              <SelectTrigger className="h-9 w-44" aria-label={t("campus")}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>{tc("all")}</SelectItem>
                {institution?.campuses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Label className="ml-1 font-normal">
              <Switch checked={url.get("teachers") === "true"} onCheckedChange={(v) => url.set({ teachers: v ? "true" : null })} /> {t("teachersOnly")}
            </Label>
          </div>
          <ServerTable
            columns={columns}
            rows={list.data?.items}
            rowKey={(e) => e.id}
            total={list.data?.total ?? 0}
            page={page}
            pageSize={25}
            onPage={(p) => url.set({ page: String(p) }, false)}
            loading={list.isFetching}
            error={list.error}
            onRetry={() => list.refetch()}
            onRowClick={(e) => router.push(`/staff/${e.id}`)}
            renderCard={(e) => (
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-medium">{e.fullName}</p>
                  <StaffStatusBadge status={e.status} />
                </div>
                <p className="text-xs text-muted-foreground"><span className="font-mono">{e.employeeNo}</span> · {e.designation} · {e.campus.name}</p>
              </div>
            )}
          />
        </div>
      </PageBody>
    </>
  );
}

function AddStaffDialog() {
  const t = useTranslations("staff");
  const tc = useTranslations("common");
  const qc = useQueryClient();
  const router = useRouter();
  const { institution } = useInstitutionId();
  const departments = useDepartments();
  const [open, setOpen] = useState(false);
  const today = useToday();
  const form = useZodForm(employeeSchema, { employmentType: "PERMANENT", isTeacher: true });
  useEffect(() => {
    if (today && !form.values.joinDate) form.set("joinDate", today);
  }, [today]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useMutation({
    mutationFn: (body: unknown) => api<{ id: string; employeeNo: string }>("tenant/staff", { method: "POST", body }),
    onSuccess: (r) => {
      toast.success(`${r.employeeNo} ✓`);
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["staff"] });
      router.push(`/staff/${r.id}`);
    },
    onError: (e) => {
      form.applyServerError(e);
      toastError(e);
    },
  });
  const text = (k: "fullName" | "fullNameBn" | "designation" | "phone" | "email" | "employeeNo" | "specialization" | "qualification" | "joinDate", label: string, extra: React.ComponentProps<"input"> & { hint?: string; required?: boolean } = {}) => {
    const { hint, required, ...rest } = extra;
    return (
      <Field id={`s-${k}`} label={label} error={form.errors[k]} hint={hint} required={required}>
        <Input id={`s-${k}`} name={k} value={(form.values[k] as string) ?? ""} onChange={(e) => form.set(k, e.target.value || undefined)} aria-invalid={!!form.errors[k]} {...rest} />
      </Field>
    );
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button><Plus /> {t("add")}</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t("add")}</DialogTitle></DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const data = form.validate();
            if (data) m.mutate(data);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {text("fullName", tc("name"), { required: true })}
            {text("fullNameBn", tc("nameBn"), { lang: "bn" })}
            {text("designation", t("designation"), { required: true })}
            {text("employeeNo", t("employeeNo"), { hint: t("employeeNoHint") })}
            <Field id="s-campus" label={t("campus")} error={form.errors.campusId} required>
              <Select value={form.values.campusId ?? ""} onValueChange={(v) => form.set("campusId", v)}>
                <SelectTrigger id="s-campus" className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{institution?.campuses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field id="s-dept" label={t("department")}>
              <Select value={form.values.departmentId ?? ""} onValueChange={(v) => form.set("departmentId", v)}>
                <SelectTrigger id="s-dept" className="w-full"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>{departments.data?.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            {text("phone", tc("phone"), { required: true, inputMode: "tel" })}
            {text("email", tc("email"), { type: "email" })}
            {text("joinDate", t("joinDate"), { type: "date", required: true })}
            <Field id="s-type" label={t("employmentType")}>
              <Select value={form.values.employmentType ?? "PERMANENT"} onValueChange={(v) => form.set("employmentType", v as "PERMANENT")}>
                <SelectTrigger id="s-type" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{EMPLOYMENT_TYPE.map((x) => <SelectItem key={x} value={x}>{t(`types.${x}`)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <Label className="font-normal">
            <Switch checked={!!form.values.isTeacher} onCheckedChange={(v) => form.set("isTeacher", v)} /> {t("isTeacher")}
          </Label>
          {form.values.isTeacher && (
            <div className="grid gap-4 sm:grid-cols-2">
              {text("specialization", t("specialization"))}
              {text("qualification", t("qualification"))}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={m.isPending}>{m.isPending ? tc("saving") : tc("create")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
