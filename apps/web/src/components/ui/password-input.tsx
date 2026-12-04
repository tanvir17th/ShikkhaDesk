"use client";

import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import { Input } from "@/components/ui/input";

type Props = Omit<React.ComponentProps<"input">, "type"> & {
  /** Start with the password shown (e.g. an administrator typing a temporary password to hand over). */
  defaultVisible?: boolean;
};

/** Password field with an accessible show/hide toggle (NFR-014). */
function PasswordInput({ className, defaultVisible = false, disabled, ...props }: Props) {
  const t = useTranslations("common");
  const [visible, setVisible] = React.useState(defaultVisible);
  const label = t(visible ? "hidePassword" : "showPassword");
  return (
    <div className="relative w-full min-w-0 flex-1">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        disabled={disabled}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn("pr-10", className)}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        disabled={disabled}
        aria-label={label}
        title={label}
        aria-pressed={visible}
        aria-controls={props.id}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"
      >
        {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

export { PasswordInput };
