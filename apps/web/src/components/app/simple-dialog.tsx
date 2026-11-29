"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Form-in-dialog wrapper: submit returns true to close. */
export function FormDialog({
  trigger,
  title,
  description,
  submitLabel,
  onSubmit,
  pending,
  children,
  wide,
}: {
  trigger: ReactNode;
  title: string;
  description?: string;
  submitLabel?: string;
  onSubmit: () => Promise<boolean> | boolean;
  pending?: boolean;
  children: ReactNode;
  wide?: boolean;
}) {
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className={wide ? "sm:max-w-2xl" : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onSubmit()) setOpen(false);
          }}
        >
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>{tc("cancel")}</Button>
            <Button type="submit" disabled={pending}>{pending ? tc("saving") : (submitLabel ?? tc("save"))}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
