"use client";

import * as React from "react";
import { errorMessage } from "@/lib/utils";
import { useToast } from "@/providers/toast";

type Outcome<T> = (T extends void ? true : T) | undefined;

/**
 * Wraps a mutation (usually an `api.*` command): shows a toast on success or
 * failure and resolves to the result (or `true` for void commands), or to
 * undefined on failure, so callers can write `if (await run(...)) close()`.
 */
export function useAction() {
  const toast = useToast();
  return React.useCallback(
    async <T,>(fn: () => T | Promise<T>, success?: string): Promise<Outcome<T>> => {
      try {
        const out = await fn();
        if (success) toast("success", success);
        return (out === undefined ? true : out) as Outcome<T>;
      } catch (e) {
        toast("error", errorMessage(e));
        return undefined;
      }
    },
    [toast],
  );
}
