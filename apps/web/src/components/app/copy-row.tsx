"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Field } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** A read-only value with a copy button (links, temporary passwords). */
export function CopyRow({ id, label, value }: { id: string; label: string; value: string }) {
  const t = useTranslations("staff.account");
  const [copied, setCopied] = useState(false);
  return (
    <Field id={id} label={label}>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="font-mono text-xs" onFocus={(x) => x.currentTarget.select()} />
        <Button type="button" variant="outline" aria-label={t("copy")} onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => toast.error(t("copyFailed")))}>{copied ? <Check /> : <Copy />}</Button>
      </div>
    </Field>
  );
}
