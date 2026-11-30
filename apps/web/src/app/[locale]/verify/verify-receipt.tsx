"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ShieldAlert, ShieldQuestion, Undo2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { LangToggle, ThemeSwitcher } from "@/components/shell/controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { useMoney } from "@/lib/client/finance";
import { cn } from "@/lib/utils";

type Verification =
  | { found: false }
  | {
      found: true; status: "VALID" | "REVERSED" | "TAMPERED"; receiptNumber: string; paymentNumber: string; amountMinor: string; receivedOn: string; method: string;
      institution: { name: string; nameBn: string | null } | null; organisation: string | null; student: { name: string; studentNo: string } | null;
    };

/** FR-066 public receipt check: anyone holding a printed receipt can confirm it, no sign-in. */
export function VerifyReceipt({ code }: { code?: string }) {
  const t = useTranslations("verify");
  const lang = useLocale();
  const router = useRouter();
  const { money } = useMoney();
  const [input, setInput] = useState(code ?? "");
  const clean = (code ?? "").replace(/[\s-]/g, "").toUpperCase();
  const q = useQuery({
    queryKey: ["verify", clean],
    enabled: clean.length >= 10,
    queryFn: async () => {
      const r = await fetch(`/api/verify/${clean}`);
      if (r.status === 429) throw new Error("Too many checks — wait a minute and try again.");
      return (await r.json()) as Verification;
    },
    retry: false,
  });
  const d = q.data;
  const tone =
    !d ? null
    : !d.found ? { icon: ShieldQuestion, cls: "border-border", title: t("notFound"), hint: t("notFoundHint") }
    : d.status === "VALID" ? { icon: CheckCircle2, cls: "border-emerald-500/40 bg-emerald-500/5", title: t("valid"), hint: t("validHint") }
    : d.status === "REVERSED" ? { icon: Undo2, cls: "border-amber-500/40 bg-amber-500/5", title: t("reversed"), hint: t("reversedHint") }
    : { icon: ShieldAlert, cls: "border-red-500/40 bg-red-500/5", title: t("tampered"), hint: t("tamperedHint") };

  return (
    <main className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center gap-2 px-4 py-3">
        <LogoMark className="size-7" />
        <Wordmark className="h-4" />
        <span className="ml-auto flex items-center gap-1"><LangToggle /><ThemeSwitcher /></span>
      </header>
      <div className="mx-auto w-full max-w-md flex-1 space-y-4 px-4 py-10">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("hint")}</p>
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const c = input.replace(/[\s-]/g, "").toUpperCase();
            if (c) router.push(`/verify/${c}`);
          }}
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="v-code">{t("code")}</Label>
            <Input id="v-code" className="font-mono tracking-widest uppercase" autoComplete="off" value={input} onChange={(e) => setInput(e.target.value)} />
          </div>
          <Button type="submit">{t("check")}</Button>
        </form>

        {q.error && <p role="alert" className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {tone && d && (
          <section role="status" className={cn("space-y-3 rounded-xl border p-4", tone.cls)}>
            <p className="flex items-center gap-2 font-semibold"><tone.icon className="size-5" /> {tone.title}</p>
            <p className="text-sm text-muted-foreground">{tone.hint}</p>
            {d.found && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t pt-3 text-sm">
                <dt className="text-muted-foreground">{t("institution")}</dt>
                <dd>{lang === "bn" && d.institution?.nameBn ? d.institution.nameBn : (d.institution?.name ?? d.organisation)}</dd>
                <dt className="text-muted-foreground">{t("receipt")}</dt>
                <dd className="font-mono">{d.receiptNumber}</dd>
                <dt className="text-muted-foreground">{t("student")}</dt>
                <dd>{d.student ? `${d.student.name} · ${d.student.studentNo}` : "—"}</dd>
                <dt className="text-muted-foreground">{t("amount")}</dt>
                <dd className="font-semibold">{money(d.amountMinor)}</dd>
                <dt className="text-muted-foreground">{t("date")}</dt>
                <dd className="num">{d.receivedOn}</dd>
              </dl>
            )}
            <p className="text-xs text-muted-foreground">{t("privacy")}</p>
          </section>
        )}
      </div>
    </main>
  );
}
