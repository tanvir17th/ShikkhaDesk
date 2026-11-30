"use client";

import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { useLocale } from "next-intl";
import { toastError } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/client/api";

/**
 * Downloads a server-rendered PDF (FR-060 / FR-066 / FR-081). `path` is the BFF-relative API
 * path; the current UI language is passed so the document matches what the user reads.
 */
export function PdfButton({ path, fileName, label, variant = "default", className }: { path: string; fileName: string; label: string; variant?: "default" | "outline"; className?: string }) {
  const lang = useLocale();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant={variant}
      className={className}
      disabled={busy}
      aria-busy={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await downloadFile(`${path}${path.includes("?") ? "&" : "?"}lang=${lang === "bn" ? "bn" : "en"}`, fileName);
        } catch (e) {
          toastError(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <FileDown />} {label}
    </Button>
  );
}
