import { cn, humanize } from "@/lib/utils";

const tones = {
  gray: "bg-muted text-muted-foreground",
  blue: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  green: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  red: "bg-red-500/15 text-red-700 dark:text-red-300",
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
} as const;
export type Tone = keyof typeof tones;

export function Badge({ tone = "gray", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONES: Record<string, Tone> = {
  active: "green", approved: "green", present: "green", paid: "green", reimbursed: "green", completed: "green", resolved: "green",
  published: "violet", hired: "green", on_track: "green", available: "green", open: "blue", processed: "blue", submitted: "blue",
  in_progress: "blue", interview: "blue", screening: "blue", assigned: "blue", wfh: "blue", pending_manager: "blue",
  trial: "amber", pending: "amber", late: "amber", half_day: "amber", draft: "gray", invited: "amber", on_notice: "amber",
  at_risk: "amber", offer: "violet", locked: "violet", repair: "amber", on_hold: "amber", pending_self: "amber",
  suspended: "red", rejected: "red", absent: "red", behind: "red", urgent: "red", high: "amber", cancelled: "gray",
  withdrawn: "gray", closed: "gray", exited: "gray", retired: "gray", disabled: "gray", applied: "gray",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONES[status] ?? "gray"}>{label ?? humanize(status)}</Badge>;
}
