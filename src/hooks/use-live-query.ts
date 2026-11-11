"use client";

import * as React from "react";
import { errorMessage } from "@/lib/utils";
import { queryCache } from "@/lib/query-cache";
import { useDataVersion } from "@/providers/app-provider";

/**
 * Runs an async API query and re-runs it whenever data changes (any
 * successful command, in this or another tab) or a dependency changes.
 *
 * Stale-while-revalidate: the last result of the same query (same code and
 * dependencies) is shown immediately, e.g. when you come back to a page,
 * while a fresh one is fetched in the background. `loading` stays true
 * until that fresh result arrives. While refetching after a data change the
 * previous result stays visible. Errors (e.g. a module not in the plan) are
 * returned, not thrown.
 *
 * Dependencies must be primitives and, with the query's code, must identify
 * the result: they form the cache key. Wrappers that pass the same function
 * text for different queries (see usePagedQuery) must give `cacheKey`.
 */
export function useLiveQuery<T>(
  fn: () => Promise<T>,
  deps: readonly (string | number | boolean | undefined | null)[] = [],
  options: { cacheKey?: string } = {},
): { data: T | undefined; error?: string; loading: boolean } {
  const version = useDataVersion();
  const key = JSON.stringify(deps);
  const cacheKey = `${options.cacheKey ?? fn.toString()}|${key}`;
  const fnRef = React.useRef(fn);
  const [state, setState] = React.useState<{ key: string; version: number; data?: T; error?: string }>();

  React.useLayoutEffect(() => {
    fnRef.current = fn;
  });

  React.useEffect(() => {
    let live = true;
    fnRef.current().then(
      (data) => {
        queryCache.remember(cacheKey, data);
        if (live) setState({ key, version, data });
      },
      (e: unknown) =>
        live && setState((s) => ({ key, version, data: s?.key === key ? s.data : undefined, error: errorMessage(e) })),
    );
    return () => {
      live = false;
    };
    // cacheKey is derived from key and the query text, which only changes with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  const fresh = state?.key === key;
  const data = fresh ? state.data : queryCache.get<T>(cacheKey);
  return {
    data,
    error: fresh ? state.error : undefined,
    loading: !fresh || state.version !== version,
  };
}
