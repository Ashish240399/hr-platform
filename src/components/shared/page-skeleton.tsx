import * as React from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Fixed widths so rows look varied without random values (stable between renders). */
const WIDTHS = ["w-2/3", "w-1/2", "w-3/4", "w-2/5", "w-3/5", "w-1/3"];
const w = (i: number) => WIDTHS[i % WIDTHS.length];

export function HeaderSkeleton({ actions = true }: { actions?: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-72 max-w-[70vw]" />
      </div>
      {actions && (
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 w-32" />
        </div>
      )}
    </div>
  );
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="size-9 rounded-lg" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/** A list/table card: avatar + two lines + trailing badge per row. */
export function TableSkeleton({ rows = 8, className }: { rows?: number; className?: string }) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="hidden gap-4 border-b bg-muted/40 px-4 py-3 md:flex">
        {[28, 16, 20, 20, 12].map((n, i) => (
          <Skeleton key={i} className="h-3" style={{ width: `${n}%` }} />
        ))}
      </div>
      <ul className="divide-y">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn("h-3.5", w(i))} />
              <Skeleton className={cn("h-3", w(i + 3))} />
            </div>
            <Skeleton className="hidden h-3.5 w-24 md:block" />
            <Skeleton className="h-5 w-16 rounded-full" />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** A titled card with a few text lines (matches `Section`). */
export function SectionSkeleton({ lines = 4, className }: { lines?: number; className?: string }) {
  return (
    <Card className={className}>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-7 w-16" />
      </div>
      <div className="space-y-3 p-4">
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4">
            <Skeleton className={cn("h-3.5", w(i))} />
            <Skeleton className="h-3.5 w-14" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export function CardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className={cn("h-3.5", w(i))} />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className={cn("h-3", w(i + 2))} />
        </Card>
      ))}
    </div>
  );
}

function FeedSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, i) => (
        <Card key={i} className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="h-3 w-full" />
          <Skeleton className={cn("h-3", w(i))} />
        </Card>
      ))}
    </div>
  );
}

function TabsSkeleton() {
  return (
    <div className="mb-4 flex gap-2 overflow-hidden border-b pb-2">
      {[24, 28, 20, 24].map((n, i) => (
        <Skeleton key={i} className="h-8 shrink-0" style={{ width: `${n * 4}px` }} />
      ))}
    </div>
  );
}

function FiltersSkeleton() {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <Skeleton className="h-10 min-w-48 flex-1 sm:max-w-xs" />
      <Skeleton className="h-10 w-40" />
    </div>
  );
}

export type PageSkeletonVariant = "table" | "dashboard" | "detail" | "cards" | "feed" | "form" | "tabs";

/**
 * Whole-page loading placeholder in the shape of the page that is loading,
 * so the layout doesn't jump when the data arrives.
 *
 *   if (!data) return <PageSkeleton variant="table" />;
 *
 * `header={false}` drops the title block (for content inside a page, e.g. a tab).
 */
export function PageSkeleton({ variant = "table", header = true }: { variant?: PageSkeletonVariant; header?: boolean }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {header && <HeaderSkeleton actions={variant !== "detail" && variant !== "form"} />}
      {variant === "table" && (
        <>
          <FiltersSkeleton />
          <TableSkeleton />
        </>
      )}
      {variant === "dashboard" && (
        <div className="space-y-5">
          <StatsSkeleton />
          <div className="grid gap-5 lg:grid-cols-3">
            <SectionSkeleton className="lg:col-span-2" lines={6} />
            <SectionSkeleton lines={6} />
          </div>
          <TableSkeleton rows={4} />
        </div>
      )}
      {variant === "detail" && (
        <div className="space-y-5">
          <Card className="flex items-center gap-4 p-4">
            <Skeleton className="size-16 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3.5 w-64 max-w-full" />
              <div className="flex gap-2 pt-1">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </Card>
          <TabsSkeleton />
          <div className="grid gap-5 lg:grid-cols-2">
            <SectionSkeleton lines={5} />
            <SectionSkeleton lines={5} />
          </div>
        </div>
      )}
      {variant === "cards" && <CardsSkeleton />}
      {variant === "feed" && <FeedSkeleton />}
      {variant === "form" && (
        <div className="grid gap-5 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="space-y-4 p-4">
              <Skeleton className="h-4 w-36" />
              {[0, 1, 2].map((j) => (
                <div key={j} className="space-y-2">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ))}
            </Card>
          ))}
        </div>
      )}
      {variant === "tabs" && (
        <>
          <TabsSkeleton />
          <div className="space-y-5">
            <StatsSkeleton />
            <TableSkeleton rows={6} />
          </div>
        </>
      )}
    </div>
  );
}
