"use client";

import { Badge } from "@/components/ui/badge";
import { useTenantPreview } from "@/lib/tenant/tenant-preview";

const TENANTS = [
  { name: "Udayan Education Trust", sub: "udayan", plan: "Enterprise", students: 2847, status: "active" },
  { name: "Notre Model College", sub: "nmc", plan: "Growth", students: 1210, status: "active" },
  { name: "Sunrise Kindergarten", sub: "sunrise", plan: "Starter", students: 184, status: "trial" },
  { name: "Green Valley School", sub: "greenvalley", plan: "Growth", students: 960, status: "grace" },
  { name: "Old Town Academy", sub: "oldtown", plan: "Starter", students: 0, status: "suspended" },
];
const STATUS = {
  active: "success",
  trial: "info",
  grace: "warning",
  suspended: "destructive",
} as const;

export function PlatformHome() {
  const { fmt } = useTenantPreview();
  return (
    <div className="space-y-4 p-4 @2xl/shell:p-6">
      <div className="grid grid-cols-2 gap-3 @4xl/shell:grid-cols-4">
        {[
          ["Tenants", fmt.number(128)],
          ["Students under management", fmt.number(214560)],
          ["MRR", fmt.money(482000000, "data", { showMinor: false })],
          ["API p95 (24h)", "312 ms"],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{l}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-semibold">Tenant</th>
              <th className="hidden px-4 py-2 text-left font-semibold @3xl/shell:table-cell">Plan</th>
              <th className="px-4 py-2 text-right font-semibold">Students</th>
              <th className="px-4 py-2 text-left font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {TENANTS.map((t) => (
              <tr key={t.sub} className="h-10 hover:bg-muted">
                <td className="px-4">
                  <span className="font-medium">{t.name}</span>
                  <span className="block text-xs text-muted-foreground">{t.sub}.shikkhadesk.com</span>
                </td>
                <td className="hidden px-4 @3xl/shell:table-cell">{t.plan}</td>
                <td className="px-4 num">{fmt.number(t.students)}</td>
                <td className="px-4">
                  <Badge variant={STATUS[t.status as keyof typeof STATUS]} className="capitalize">{t.status}</Badge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
