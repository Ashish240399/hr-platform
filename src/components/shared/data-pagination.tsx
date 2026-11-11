"use client";

import * as React from "react";
import { PAGE_SIZE_OPTIONS, pageWindow, paginate, type Page, type PageRequest } from "@/api/pagination";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { usePageState } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";

export interface DataPaginationProps {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  /** Noun for the summary, e.g. "employees". */
  label?: string;
  className?: string;
}

/** Footer for a list: "Showing 11–20 of 57", rows per page, and shadcn page links. */
export function DataPagination({ page, pageSize, total, totalPages, onPageChange, onPageSizeChange, label = "results", className }: DataPaginationProps) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const go = (n: number) => n >= 1 && n <= totalPages && n !== page && onPageChange(n);
  return (
    <div className={cn("flex flex-col items-center gap-3 border-t px-4 py-3 text-sm sm:flex-row sm:justify-between", className)}>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-muted-foreground">
        <span aria-live="polite">
          Showing <b className="font-medium text-foreground tabular-nums">{from}–{to}</b> of <b className="font-medium text-foreground tabular-nums">{total}</b> {label}
        </span>
        {onPageSizeChange && (
          <label className="flex items-center gap-2">
            <span>Rows per page</span>
            <Select className="h-8 w-auto pr-7 text-xs" value={pageSize} onChange={(e) => onPageSizeChange(Number(e.target.value))} aria-label="Rows per page">
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </label>
        )}
      </div>
      <Pagination className="mx-0 w-auto">
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious disabled={page <= 1} onClick={() => go(page - 1)} />
          </PaginationItem>
          {pageWindow(page, totalPages).map((n, i) => (
            <PaginationItem key={n === "ellipsis" ? `e${i}` : n}>
              {n === "ellipsis" ? (
                <PaginationEllipsis />
              ) : (
                <PaginationLink isActive={n === page} aria-label={`Page ${n}`} onClick={() => go(n)}>{n}</PaginationLink>
              )}
            </PaginationItem>
          ))}
          <PaginationItem>
            <PaginationNext disabled={page >= totalPages} onClick={() => go(page + 1)} />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  );
}

/** Pager props for a server `Page` plus the page state that requested it. */
export function pagerProps<T>(data: Page<T> | undefined, state: { setPage: (n: number) => void; setPageSize: (n: number) => void }) {
  return {
    page: data?.page ?? 1,
    pageSize: data?.pageSize ?? 10,
    total: data?.total ?? 0,
    totalPages: data?.totalPages ?? 1,
    onPageChange: state.setPage,
    onPageSizeChange: state.setPageSize,
  };
}

/**
 * Pages a list that is already in the browser (derived or combined lists).
 * Renders `children` with the current page's items, then the pagination bar.
 * The page resets to 1 when `resetKey` changes (e.g. a search term or tab).
 * Use `variant="card"` under a grid of cards (the bar gets its own card).
 */
export function Paginated<T>({
  items,
  children,
  resetKey,
  pageSize: initialPageSize,
  label,
  sort,
  variant = "inline",
  footerClassName,
}: {
  items: readonly T[];
  children: (pageItems: T[]) => React.ReactNode;
  resetKey?: string | number | boolean;
  pageSize?: number;
  label?: string;
  sort?: PageRequest["sort"];
  variant?: "inline" | "card";
  footerClassName?: string;
}) {
  const state = usePageState({ pageSize: initialPageSize, resetOn: [resetKey] });
  const page = paginate(items, { page: state.page, pageSize: state.pageSize, sort });
  return (
    <>
      {children(page.items)}
      {variant === "card" ? (
        page.total > 0 && <Card className="mt-3"><DataPagination {...pagerProps(page, state)} label={label} className="border-t-0" /></Card>
      ) : (
        <DataPagination {...pagerProps(page, state)} label={label} className={footerClassName} />
      )}
    </>
  );
}
