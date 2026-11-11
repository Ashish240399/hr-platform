"use client";

import * as React from "react";
import { errorMessage } from "@/lib/utils";
import { useDataVersion } from "@/providers/app-provider";

/**
 * Runs an async API query and re-runs it whenever data changes (any
 * successful command, in this or another tab) or a dependency changes.
 * While refetching after a data change the previous result stays visible;
 * when dependencies change, `data` is undefined until the new result arrives.
 * Errors (e.g. a module not in the plan) are returned, not thrown.
 * Dependencies must be primitives.
 */
export function useLiveQuery<T>(
  fn: () => Promise<T>,
  deps: readonly (string | number | boolean | undefined | null)[] = [],
): { data: T | undefined; error?: string; loading: boolean } {
  const version = useDataVersion();
  const key = JSON.stringify(deps);
  const fnRef = React.useRef(fn);
  const [state, setState] = React.useState<{ key: string; version: number; data?: T; error?: string }>();

  React.useLayoutEffect(() => {
    fnRef.current = fn;
  });

  React.useEffect(() => {
    let live = true;
    fnRef.current().then(
      (data) => live && setState({ key, version, data }),
      (e: unknown) =>
        live && setState((s) => ({ key, version, data: s?.key === key ? s.data : undefined, error: errorMessage(e) })),
    );
    return () => {
      live = false;
    };
  }, [key, version]);

  const fresh = state?.key === key;
  return {
    data: fresh ? state.data : undefined,
    error: fresh ? state.error : undefined,
    loading: !fresh || state.version !== version,
  };
}
