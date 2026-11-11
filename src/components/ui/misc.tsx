"use client";

import * as React from "react";
import { apiClient } from "@/lib/api/client";
import { cn, initials } from "@/lib/utils";

/** Initials avatar, or the profile photo when `photoFileId` is set. */
export function Avatar({ name, className, photoFileId }: { name: string; className?: string; photoFileId?: string }) {
  const hue = [...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
  if (photoFileId)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- authenticated API image, not a static asset
      <img src={apiClient.fileUrl(photoFileId, true)} alt="" className={cn("inline-block size-9 shrink-0 rounded-full object-cover", className)} />
    );
  return (
    <span
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", className)}
      style={{ background: `hsl(${hue} 55% 50%)` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-muted", className)} role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition",
            value === t.id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t.label}
          {t.count !== undefined && t.count > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">{t.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Table({ head, children }: { head: React.ReactNode[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground uppercase">
            {head.map((h, i) => (
              <th key={i} className="px-4 py-2 font-medium whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-4 py-2.5 align-middle", className)} {...props} />;
}
