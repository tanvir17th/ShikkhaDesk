"use client";

import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, FileClock, Loader2, ShieldAlert } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/* ──────────────────────────────────────────────────────────────────────────
 * Tier 1 — reversible. Simple confirm; the button names the action.
 * ────────────────────────────────────────────────────────────────────────── */
export function ConfirmDialog({
  trigger,
  title,
  description,
  actionLabel,
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  description: ReactNode;
  actionLabel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{actionLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const MIN_REASON = 10;

function AuditNote({ children }: { children?: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
      <FileClock className="mt-0.5 size-3.5 shrink-0" />
      {children ?? "Your name, the time and this reason will be recorded in the audit log."}
    </p>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * Tier 2 — reason-required (BR-007 attendance correction, concessions, …).
 * ────────────────────────────────────────────────────────────────────────── */
export function ReasonDialog({
  trigger,
  title,
  description,
  actionLabel,
  onConfirm,
  open,
  onOpenChange,
}: {
  trigger?: ReactNode;
  title: string;
  description: ReactNode;
  actionLabel: string;
  onConfirm: (reason: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [internalOpen, setInternalOpen] = useState(false);
  const valid = reason.trim().length >= MIN_REASON;
  return (
    <Dialog
      open={open ?? internalOpen}
      onOpenChange={(o) => {
        if (!o) setReason("");
        setInternalOpen(o);
        onOpenChange?.(o);
      }}
    >
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            onConfirm(reason.trim());
            setReason("");
            onOpenChange?.(false);
            setInternalOpen(false);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-reason`}>
              Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id={`${id}-reason`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Guardian submitted a medical certificate on 28 Nov"
              aria-describedby={`${id}-hint`}
              required
            />
            <p id={`${id}-hint`} className="text-xs text-muted-foreground num text-left">
              {reason.trim().length}/{MIN_REASON} characters minimum
            </p>
          </div>
          <AuditNote />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={!valid}>
              {actionLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ──────────────────────────────────────────────────────────────────────────
 * Tier 3 — irreversible / financial / publication.
 * Impact summary + required reason + type-to-confirm + idempotency key.
 * Wording never says "delete" or "undo" for confirmed financial records (BR-011).
 * ────────────────────────────────────────────────────────────────────────── */
export function CriticalConfirmDialog({
  trigger,
  title,
  impact,
  confirmPhrase,
  actionLabel,
  tone = "destructive",
  onConfirm,
}: {
  trigger: ReactNode;
  title: string;
  impact: ReactNode[];
  /** What the user must type, e.g. a receipt number or PUBLISH. */
  confirmPhrase: string;
  actionLabel: string;
  tone?: "destructive" | "primary";
  onConfirm: (input: { reason: string; idempotencyKey: string }) => Promise<void>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // One key per dialog session: retries after a network error reuse it, so the server dedupes.
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const valid = reason.trim().length >= MIN_REASON && typed.trim() === confirmPhrase;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (submitting) return;
        setOpen(o);
        if (o) setIdempotencyKey(crypto.randomUUID());
        else {
          setReason("");
          setTyped("");
        }
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <div
            className={cn(
              "mb-1 flex size-10 items-center justify-center rounded-full",
              tone === "destructive" ? "bg-destructive-subtle text-destructive-subtle-foreground" : "bg-secondary text-secondary-foreground",
            )}
          >
            {tone === "destructive" ? <ShieldAlert className="size-5" /> : <AlertTriangle className="size-5" />}
          </div>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>This action can’t be reversed from this screen. Please review the impact.</DialogDescription>
        </DialogHeader>

        <ul className="space-y-1.5 rounded-lg border bg-surface-muted p-3 text-sm">
          {impact.map((line, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground/50" />
              <span>{line}</span>
            </li>
          ))}
        </ul>

        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid || submitting) return;
            setSubmitting(true);
            try {
              await onConfirm({ reason: reason.trim(), idempotencyKey });
              setOpen(false);
              setReason("");
              setTyped("");
            } finally {
              setSubmitting(false);
            }
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-reason`}>
              Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-confirm`}>
              Type <code className="rounded bg-muted px-1 font-mono text-[13px] font-semibold">{confirmPhrase}</code> to confirm
            </Label>
            <Input
              id={`${id}-confirm`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              aria-invalid={typed.length > 0 && typed !== confirmPhrase.slice(0, typed.length)}
            />
          </div>
          <AuditNote>
            Recorded in the audit log with your identity and reason. Request key{" "}
            <code className="font-mono">{idempotencyKey.slice(0, 8)}</code> prevents duplicate submission.
          </AuditNote>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={submitting} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={tone === "destructive" ? "destructive-solid" : "default"} disabled={!valid || submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              {actionLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
