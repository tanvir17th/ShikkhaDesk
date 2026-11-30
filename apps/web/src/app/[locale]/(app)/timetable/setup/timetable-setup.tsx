"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Coffee, Loader2, Pencil, Plus, Save, Trash2, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ROOM_TYPES, type RoomType } from "@shikkhadesk/shared";
import { EmptyBlock, ErrorBlock, Field, LoadingBlock, PageBody, PageHeader, Section, toastError } from "@/components/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, qs } from "@/lib/client/api";
import { useCan, useInstitutionId } from "@/lib/client/session";
import { cn } from "@/lib/utils";

interface PeriodRow { key: string; label: string; startTime: string; endTime: string; isBreak: boolean }
interface Room { id: string; campusId: string; code: string; name: string; capacity: number | null; type: RoomType; isActive: boolean; campus: { name: string }; _count: { entries: number } }

let seq = 0;
const k = () => `r${++seq}`;

/**
 * FR-044 / FR-045 setup: the institution's bell schedule and its rooms. Period numbers follow
 * row order (P1, P2 …); the API refuses changes that would strand classes already in the
 * routine, and the timetable builder picks the new schedule up immediately.
 */
export function TimetableSetup() {
  const t = useTranslations("ttSetup");
  const { institution } = useInstitutionId();
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <PageBody>
        {!institution ? <LoadingBlock rows={6} /> : (
          <div className="grid gap-4 xl:grid-cols-2">
            <BellSchedule institutionId={institution.id} />
            <Rooms campuses={institution.campuses} />
          </div>
        )}
      </PageBody>
    </>
  );
}

function BellSchedule({ institutionId }: { institutionId: string }) {
  const t = useTranslations("ttSetup");
  const can = useCan();
  const qc = useQueryClient();
  const manage = can("timetable.manage");
  const q = useQuery({
    queryKey: ["periods", institutionId],
    queryFn: () => api<{ number: number; label: string | null; startTime: string; endTime: string; isBreak: boolean }[]>(`tenant/timetable/periods${qs({ institutionId })}`),
  });
  const [rows, setRows] = useState<PeriodRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!q.data) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the working copy when the server data changes
    setRows(q.data.map((p) => ({ key: k(), label: p.label ?? "", startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak })));
    setDirty(false);
  }, [q.data]);

  const edit = (next: PeriodRow[]) => {
    setRows(next);
    setDirty(true);
  };
  const update = (i: number, patch: Partial<PeriodRow>) => edit(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    // Times stay with their slot; only the order (and so the period number) changes.
    [next[i], next[j]] = [{ ...next[j]!, startTime: next[i]!.startTime, endTime: next[i]!.endTime }, { ...next[i]!, startTime: next[j]!.startTime, endTime: next[j]!.endTime }];
    edit(next);
  };
  const add = () => {
    const last = rows[rows.length - 1];
    const start = last?.endTime ?? "08:00";
    const [h, m] = start.split(":").map(Number) as [number, number];
    const end = `${String(Math.min(23, h + (m + 45 >= 60 ? 1 : 0))).padStart(2, "0")}:${String((m + 45) % 60).padStart(2, "0")}`;
    edit([...rows, { key: k(), label: "", startTime: start, endTime: end, isBreak: false }]);
  };

  // Client-side preview of the server rules (the API re-checks everything).
  const problems = rows.flatMap((r, i) => {
    const out: string[] = [];
    if (!(r.endTime > r.startTime)) out.push(t("endBeforeStart", { n: i + 1 }));
    if (i > 0 && r.startTime < rows[i - 1]!.endTime) out.push(t("overlaps", { n: i + 1, prev: i }));
    return out;
  });

  const save = async () => {
    setSaving(true);
    try {
      await api("tenant/timetable/periods", {
        method: "PUT",
        body: { institutionId, periods: rows.map((r, i) => ({ number: i + 1, label: r.label.trim() || null, startTime: r.startTime, endTime: r.endTime, isBreak: r.isBreak })) },
      });
      toast.success(t("saved"));
      // The builder and every routine view re-read the schedule.
      void qc.invalidateQueries({ queryKey: ["periods"] });
      void qc.invalidateQueries({ queryKey: ["timetable"] });
      void qc.invalidateQueries({ queryKey: ["timetable-mine"] });
    } catch (e) {
      toastError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section
      title={t("bellSchedule")}
      actions={manage && (
        <span className="flex gap-2">
          {dirty && <Button size="sm" variant="ghost" onClick={() => void q.refetch().then(() => setDirty(false))}><Undo2 /> {t("discard")}</Button>}
          <Button size="sm" disabled={!dirty || saving || problems.length > 0} onClick={() => void save()}>{saving ? <Loader2 className="animate-spin" /> : <Save />} {t("save")}</Button>
        </span>
      )}
    >
      {q.isLoading ? <LoadingBlock rows={6} /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-2 p-3">
          {!rows.length && <EmptyBlock>{t("noPeriods")}</EmptyBlock>}
          <ol className="space-y-2" aria-label={t("bellSchedule")}>
            {rows.map((r, i) => (
              <li key={r.key} className={cn("flex flex-wrap items-center gap-2 rounded-lg border p-2", r.isBreak && "bg-muted/50")}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted font-mono text-xs font-semibold" aria-label={t("periodN", { n: i + 1 })}>
                  {r.isBreak ? <Coffee className="size-4" /> : `P${i + 1}`}
                </span>
                <Input aria-label={t("label")} placeholder={r.isBreak ? t("breakPlaceholder") : t("labelPlaceholder")} className="h-9 min-w-28 flex-1" value={r.label} disabled={!manage} onChange={(e) => update(i, { label: e.target.value })} />
                <Input aria-label={t("start", { n: i + 1 })} type="time" className="num h-9 w-28" value={r.startTime} disabled={!manage} onChange={(e) => update(i, { startTime: e.target.value })} />
                <span aria-hidden>–</span>
                <Input aria-label={t("end", { n: i + 1 })} type="time" className="num h-9 w-28" value={r.endTime} disabled={!manage} onChange={(e) => update(i, { endTime: e.target.value })} />
                <label className="flex items-center gap-1.5 text-xs">
                  <Switch checked={r.isBreak} disabled={!manage} onCheckedChange={(v) => update(i, { isBreak: v })} aria-label={t("breakN", { n: i + 1 })} /> {t("break")}
                </label>
                {manage && (
                  <span className="ml-auto flex">
                    <Button size="icon-sm" variant="ghost" aria-label={t("moveUp")} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={t("moveDown")} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={t("remove", { n: i + 1 })} onClick={() => edit(rows.filter((_, j) => j !== i))}><Trash2 /></Button>
                  </span>
                )}
              </li>
            ))}
          </ol>
          {problems.length > 0 && (
            <ul role="alert" className="space-y-0.5 rounded-md bg-destructive-subtle px-3 py-2 text-xs text-destructive-subtle-foreground">
              {problems.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
          {manage && <Button size="sm" variant="outline" onClick={add} disabled={rows.length >= 12}><Plus /> {t("addPeriod")}</Button>}
          <p className="text-xs text-muted-foreground">{t("scheduleHint")}</p>
        </div>
      )}
    </Section>
  );
}

function Rooms({ campuses }: { campuses: { id: string; code: string; name: string }[] }) {
  const t = useTranslations("ttSetup");
  const can = useCan();
  const qc = useQueryClient();
  const manage = can("timetable.manage");
  const q = useQuery({ queryKey: ["rooms"], queryFn: () => api<Room[]>("tenant/timetable/rooms") });
  const [editing, setEditing] = useState<Room | "new" | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["rooms"] });
    void qc.invalidateQueries({ queryKey: ["timetable"] });
  };
  const toggle = async (r: Room) => {
    try {
      await api(`tenant/timetable/rooms/${r.id}`, { method: "PATCH", body: { isActive: !r.isActive } });
      toast.success(r.isActive ? t("roomDeactivated") : t("roomActivated"));
      refresh();
    } catch (e) {
      toastError(e);
    }
  };
  return (
    <Section title={t("rooms")} actions={manage && <Button size="sm" onClick={() => setEditing("new")}><Plus /> {t("addRoom")}</Button>}>
      {q.isLoading ? <LoadingBlock rows={6} /> : q.error || !q.data ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : !q.data.length ? <EmptyBlock>{t("noRooms")}</EmptyBlock> : (
        <ul className="divide-y">
          {q.data.map((r) => (
            <li key={r.id} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm", !r.isActive && "opacity-60")}>
              <span className="w-16 font-mono text-xs font-semibold">{r.code}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name}</span>
                <span className="block text-xs text-muted-foreground">{r.campus.name} · {t(`types.${r.type}`)}{r.capacity ? ` · ${t("seats", { n: r.capacity })}` : ""} · {t("bookings", { n: r._count.entries })}</span>
              </span>
              {!r.isActive && <Badge variant="muted">{t("inactive")}</Badge>}
              {manage && (
                <span className="flex items-center gap-1">
                  <Button size="icon-sm" variant="ghost" aria-label={t("editRoom", { code: r.code })} onClick={() => setEditing(r)}><Pencil /></Button>
                  <Switch checked={r.isActive} onCheckedChange={() => void toggle(r)} aria-label={t("activeRoom", { code: r.code })} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <RoomDialog room={editing} campuses={campuses} onClose={() => setEditing(null)} onSaved={refresh} />
    </Section>
  );
}

function RoomDialog({ room, campuses, onClose, onSaved }: { room: Room | "new" | null; campuses: { id: string; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const t = useTranslations("ttSetup");
  const lang = useLocale();
  const isNew = room === "new";
  const [v, setV] = useState({ campusId: "", code: "", name: "", capacity: "", type: "CLASSROOM" as RoomType });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!room) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load the dialog's form when it opens
    setV(room === "new" ? { campusId: campuses[0]?.id ?? "", code: "", name: "", capacity: "", type: "CLASSROOM" } : { campusId: room.campusId, code: room.code, name: room.name, capacity: room.capacity ? String(room.capacity) : "", type: room.type });
  }, [room, campuses]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = { code: v.code.trim(), name: v.name.trim(), capacity: v.capacity ? Number(v.capacity) : null, type: v.type };
      if (isNew) await api("tenant/timetable/rooms", { method: "POST", body: { ...body, campusId: v.campusId } });
      else await api(`tenant/timetable/rooms/${(room as Room).id}`, { method: "PATCH", body });
      toast.success(t("roomSaved"));
      onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={!!room} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{isNew ? t("addRoom") : t("editRoom", { code: (room as Room | null)?.code ?? "" })}</DialogTitle></DialogHeader>
        <form id="room-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2" lang={lang}>
          {isNew && (
            <Field id="rm-campus" label={t("campus")} className="sm:col-span-2">
              <Select value={v.campusId} onValueChange={(x) => setV({ ...v, campusId: x })}>
                <SelectTrigger id="rm-campus" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{campuses.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          <Field id="rm-code" label={t("code")}><Input id="rm-code" required value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></Field>
          <Field id="rm-name" label={t("name")}><Input id="rm-name" required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field id="rm-type" label={t("type")}>
            <Select value={v.type} onValueChange={(x) => setV({ ...v, type: x as RoomType })}>
              <SelectTrigger id="rm-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{ROOM_TYPES.map((x) => <SelectItem key={x} value={x}>{t(`types.${x}`)}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field id="rm-cap" label={t("capacity")}><Input id="rm-cap" type="number" min={1} max={2000} inputMode="numeric" value={v.capacity} onChange={(e) => setV({ ...v, capacity: e.target.value })} /></Field>
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          <Button type="submit" form="room-form" disabled={saving || !v.code || !v.name || (isNew && !v.campusId)}>{saving && <Loader2 className="animate-spin" />} {t("save")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
