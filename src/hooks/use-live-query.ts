"use client";

import * as React from "react";
import { useDataVersion, useServices } from "@/providers/app-provider";

/**
 * Runs a service query and re-runs it whenever data changes (event bus) or a
 * dependency changes. Errors (e.g. a module not in the plan) are returned
 * instead of thrown. Dependencies must be primitives.
 */
export function useLiveQuery<T>(
  fn: () => T,
  deps: readonly (string | number | boolean | undefined | null)[] = [],
): { data: T | undefined; error?: string } {
  const services = useServices();
  const version = useDataVersion();
  const key = JSON.stringify(deps);
  return React.useMemo(() => {
    try {
      return { data: fn() };
    } catch (e) {
      return { data: undefined, error: e instanceof Error ? e.message : String(e) };
    }
    // `fn` is re-created every render; the query is keyed by data version and deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, services, key]);
}
