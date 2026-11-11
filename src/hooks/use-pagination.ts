"use client";

import * as React from "react";
import { DEFAULT_PAGE_SIZE, type Page, type PageRequest } from "@/api/pagination";
import { useLiveQuery } from "./use-live-query";

type Dep = string | number | boolean | undefined | null;

/** Current page and page size; goes back to page 1 whenever `resetOn` changes. */
export function usePageState({ pageSize: initialPageSize = DEFAULT_PAGE_SIZE, resetOn = [] }: { pageSize?: number; resetOn?: readonly Dep[] } = {}) {
  const resetKey = JSON.stringify(resetOn);
  const [state, setState] = React.useState({ page: 1, pageSize: initialPageSize, resetKey });
  // Reset during render (not in an effect) so the stale page is never requested.
  if (state.resetKey !== resetKey) setState({ ...state, page: 1, resetKey });
  const page = state.resetKey === resetKey ? state.page : 1;
  return {
    page,
    pageSize: state.pageSize,
    setPage: React.useCallback((n: number) => setState((s) => ({ ...s, page: Math.max(1, n) })), []),
    setPageSize: React.useCallback((n: number) => setState((s) => ({ ...s, page: 1, pageSize: n })), []),
  };
}

/**
 * Live query for one server-side page of a list:
 *
 *   const { data, pager } = usePagedQuery((req) => api.paged.audit.entries(req), { q }, [q]);
 *
 * `request` (search, filter, sort) is merged with the current page; changing
 * any of `deps` returns to page 1. While the next page loads, the previous one
 * stays on screen.
 */
export function usePagedQuery<T>(
  fetchPage: (req: PageRequest) => Promise<Page<T>>,
  request: Omit<PageRequest, "page" | "pageSize"> = {},
  deps: readonly Dep[] = [],
  options: { pageSize?: number } = {},
) {
  const state = usePageState({ pageSize: options.pageSize, resetOn: deps });
  const req: PageRequest = { ...request, page: state.page, pageSize: state.pageSize };
  // Every paged query wraps fetchPage in the same arrow, so key the cache by fetchPage itself.
  const { data, error, loading } = useLiveQuery(() => fetchPage(req), [...deps, state.page, state.pageSize], {
    cacheKey: `paged:${fetchPage.toString()}:${JSON.stringify(request)}`,
  });

  // Keep the previous page on screen while the next one loads.
  const [kept, setKept] = React.useState<Page<T>>();
  if (data && data !== kept) setKept(data);
  const shown = data ?? kept;

  // The server clamps a page past the end (e.g. after deleting the last row); follow it.
  if (data && data.page !== state.page) state.setPage(data.page);

  return {
    data: shown,
    error,
    loading,
    pager: {
      page: shown?.page ?? state.page,
      pageSize: shown?.pageSize ?? state.pageSize,
      total: shown?.total ?? 0,
      totalPages: shown?.totalPages ?? 1,
      onPageChange: state.setPage,
      onPageSizeChange: state.setPageSize,
    },
  };
}

/** `value`, updated only after it stops changing for `ms` (for search boxes that hit the server). */
export function useDebouncedValue<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}
