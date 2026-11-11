"use client";

import * as React from "react";
import Link from "next/link";
import { Copy, Inbox, Lock } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/form";
import { cn } from "@/lib/utils";
import { useToast } from "@/providers/toast";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "#6366f1",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          <p className="mt-1 truncate text-2xl font-semibold">{value}</p>
          {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        </div>
        {Icon && (
          <span className="rounded-lg p-2" style={{ background: `${tone}1f`, color: tone }}>
            <Icon className="size-5" />
          </span>
        )}
      </div>
    </Card>
  );
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <Inbox className="mb-2 size-8 text-muted-foreground" />
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <Card className="flex flex-col items-center gap-2 p-10 text-center">
      <Lock className="size-8 text-muted-foreground" />
      <p className="font-medium">{message}</p>
      <Link href="/app" className="text-sm text-primary underline">Back to home</Link>
    </Card>
  );
}

/** Horizontal bar list: readable on phones, no chart library needed. */
export function BarList({
  data,
  format = (n) => String(n),
  color = "var(--primary)",
}: {
  data: { label: string; value: number }[];
  format?: (n: number) => string;
  color?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <EmptyState title="No data yet" />;
  return (
    <ul className="space-y-2.5">
      {data.map((d) => (
        <li key={d.label} className="text-sm">
          <div className="mb-1 flex justify-between gap-2">
            <span className="truncate capitalize">{d.label}</span>
            <span className="font-medium tabular-nums">{format(d.value)}</span>
          </div>
          <div className="h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full" style={{ width: `${(d.value / max) * 100}%`, background: color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Vertical column chart for short time series. */
export function ColumnChart({ data, format = (n) => String(n) }: { data: { label: string; value: number }[]; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <EmptyState title="No data yet" />;
  return (
    <div className="flex h-40 items-end gap-1" role="img" aria-label="Column chart">
      {data.map((d) => (
        <div key={d.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="hidden text-[10px] text-muted-foreground group-hover:block">{format(d.value)}</span>
          <div className="w-full rounded-t bg-primary/80 transition group-hover:bg-primary" style={{ height: `${(d.value / max) * 100}%`, minHeight: 2 }} title={`${d.label}: ${format(d.value)}`} />
          <span className="w-full truncate text-center text-[10px] text-muted-foreground">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

/** Button that asks for confirmation (optionally with a required reason). */
export function ConfirmButton({
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  requireReason,
  children,
  ...props
}: Omit<ButtonProps, "onClick"> & {
  onConfirm: (reason: string) => unknown;
  title: string;
  description?: string;
  confirmLabel?: string;
  requireReason?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  return (
    <>
      <Button {...props} onClick={() => setOpen(true)}>{children}</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        description={description}
        footer={
          <>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant={props.variant === "danger" ? "danger" : "primary"}
              disabled={busy || (requireReason && reason.trim().length < 5)}
              onClick={async () => {
                setBusy(true);
                try {
                  // Stays open when the action reports failure (resolves to undefined).
                  const r = await onConfirm(reason);
                  if (r !== undefined) {
                    setOpen(false);
                    setReason("");
                  }
                } finally {
                  setBusy(false);
                }
              }}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        {requireReason ? (
          <Textarea placeholder="Reason (required, at least 5 characters)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
        ) : (
          <p className="text-sm text-muted-foreground">This action may not be reversible.</p>
        )}
      </Dialog>
    </>
  );
}

export function TempPasswordDialog({ password, email, onClose }: { password?: string; email?: string; onClose: () => void }) {
  const toast = useToast();
  return (
    <Dialog
      open={!!password}
      onClose={onClose}
      title="Temporary password"
      description="Share this with the person securely. It is shown only once; they must change it on first sign-in."
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-2">
        {email && <p className="text-sm">Sign-in email: <span className="font-medium">{email}</span></p>}
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-lg bg-muted px-3 py-2 font-mono text-lg tracking-wider">{password}</code>
          <Button
            variant="outline"
            size="icon"
            aria-label="Copy password"
            onClick={() => {
              navigator.clipboard?.writeText(password ?? "");
              toast("success", "Copied");
            }}
          >
            <Copy />
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function Section({ title, actions, children, className }: { title: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </Card>
  );
}

/** Simple controlled-form state. */
export function useForm<T extends object>(initial: T) {
  const [values, setValues] = React.useState<T>(initial);
  const set = React.useCallback(<K extends keyof T>(key: K, value: T[K]) => setValues((v) => ({ ...v, [key]: value })), []);
  const bind = <K extends keyof T>(key: K) => ({
    value: (values[key] ?? "") as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(key, e.target.value as T[K]),
  });
  return { values, set, bind, reset: (v: T = initial) => setValues(v) };
}
