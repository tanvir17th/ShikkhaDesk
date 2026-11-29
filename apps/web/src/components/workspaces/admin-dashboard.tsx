"use client";

import { ArrowDownRight, ArrowUpRight, ClipboardList, FileWarning, Receipt, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";

export function AdminDashboard() {
  const { fmt, lang } = useTenantPreview();
  const kpis = [
    { label: "Active students", value: fmt.number(2847), delta: "+38", up: true },
    { label: "Attendance today", value: fmt.percent(0.923), delta: "−1.2 pp", up: false },
    { label: "Collected (Nov)", value: fmt.money(1845650000, "data", { showMinor: false }), delta: "+8.4%", up: true },
    { label: "Outstanding dues", value: fmt.money(312400000, "data", { showMinor: false }), delta: "412 students", up: null },
  ];
  const queue = [
    { icon: FileWarning, text: "Half-Yearly results for Class 9 approved — not yet published", action: "Review", tone: "warning" as const },
    { icon: UserPlus, text: "14 admission applications awaiting review", action: "Open", tone: "info" as const },
    { icon: ClipboardList, text: "3 sections have no attendance recorded for Period 1", action: "View", tone: "destructive" as const },
    { icon: Receipt, text: "7 online payments pending provider verification", action: "Reconcile", tone: "muted" as const },
  ];
  return (
    <div className="space-y-5 p-4 @2xl/shell:p-6">
      <div>
        <h2 className="text-xl font-semibold">{lang === "bn" ? "শুভ সকাল, প্রধান শিক্ষক" : "Good morning, Principal"}</h2>
        <p className="text-sm text-muted-foreground">Udayan High School · Main campus</p>
      </div>
      <div className="grid grid-cols-2 gap-3 @4xl/shell:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border bg-card p-4">
            <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{k.value}</p>
            <p className={`mt-1 flex items-center gap-1 text-xs ${k.up === true ? "text-success" : k.up === false ? "text-destructive" : "text-muted-foreground"}`}>
              {k.up === true && <ArrowUpRight className="size-3" />}
              {k.up === false && <ArrowDownRight className="size-3" />}
              {k.delta}
            </p>
          </div>
        ))}
      </div>
      <section className="rounded-xl border bg-card">
        <h3 className="border-b px-4 py-3 text-sm font-semibold">Needs your attention</h3>
        <ul className="divide-y">
          {queue.map((q) => (
            <li key={q.text} className="flex items-center gap-3 px-4 py-3 text-sm">
              <Badge variant={q.tone} className="size-7 rounded-lg p-0">
                <q.icon className="size-3.5!" />
              </Badge>
              <span className="flex-1">{q.text}</span>
              <Button variant="outline" size="sm">{q.action}</Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
