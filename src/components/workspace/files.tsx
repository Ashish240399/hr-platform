"use client";

import * as React from "react";
import { Download, FileText, Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FilePurpose } from "@/core/domain/types";
import { FILE_RULES } from "@/core/services/files";
import { apiClient, type UploadedFile } from "@/lib/api/client";
import { cn, errorMessage } from "@/lib/utils";
import { useToast } from "@/providers/toast";

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/**
 * Picks a file and uploads it immediately. The parent stores the returned
 * id on its record (receipt, photo, document, resume …).
 */
export function FileUpload({
  purpose,
  subjectUserId,
  value,
  onChange,
  label = "Attach file",
  className,
}: {
  purpose: FilePurpose;
  subjectUserId?: string;
  value?: UploadedFile;
  onChange: (file: UploadedFile | undefined) => void;
  label?: string;
  className?: string;
}) {
  const toast = useToast();
  const input = React.useRef<HTMLInputElement>(null);
  const [busy, setBusy] = React.useState(false);
  const rule = FILE_RULES[purpose];

  const pick = async (file?: File) => {
    if (!file) return;
    if (file.size > rule.maxBytes) {
      toast("error", `The file is too large (${rule.label})`);
      return;
    }
    setBusy(true);
    try {
      onChange(await apiClient.upload(file, purpose, subjectUserId));
    } catch (e) {
      toast("error", errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className={cn("space-y-1", className)}>
      <input ref={input} type="file" className="hidden" accept={rule.types.join(",")} onChange={(e) => pick(e.target.files?.[0])} />
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <FileText className="size-4 shrink-0 text-primary" />
          <span className="min-w-0 flex-1 truncate">{value.name}</span>
          <span className="text-xs text-muted-foreground">{kb(value.size)}</span>
          <button type="button" aria-label="Remove file" onClick={() => onChange(undefined)} className="text-muted-foreground hover:text-foreground"><X className="size-4" /></button>
        </div>
      ) : (
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Paperclip />} {busy ? "Uploading…" : label}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{rule.label}</p>
    </div>
  );
}

/** Link that opens a stored file (PDFs and images inline, others as a download). */
export function FileLink({ id, name, className }: { id: string; name?: string; className?: string }) {
  return (
    <a href={apiClient.fileUrl(id, true)} target="_blank" rel="noopener noreferrer" className={cn("inline-flex items-center gap-1 text-sm text-primary hover:underline", className)}>
      <Paperclip className="size-3.5" /> {name ?? "View attachment"}
    </a>
  );
}

/** Downloads a report as CSV (Excel opens it directly). */
export function ExportButton({ dataset, params, label = "Export", size = "sm" }: { dataset: string; params?: Record<string, string | undefined>; label?: string; size?: "sm" | "md" }) {
  return (
    <a
      href={apiClient.exportUrl(dataset, params)}
      download
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg border bg-card font-medium whitespace-nowrap transition hover:bg-muted [&_svg]:size-4",
        size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm",
      )}
    >
      <Download /> {label}
    </a>
  );
}
