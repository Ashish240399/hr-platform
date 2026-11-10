"use client";

import * as React from "react";
import { errorMessage } from "@/lib/utils";
import { useToast } from "@/providers/toast";

/** Wraps a mutation: shows a toast on success or failure. Returns the result (or `true`), or undefined on failure. */
export function useAction() {
  const toast = useToast();
  return React.useCallback(
    <T,>(fn: () => T, success?: string): (T extends void ? true : T) | undefined => {
      try {
        const out = fn();
        if (success) toast("success", success);
        // Void actions return `true` so callers can tell success from failure.
        return (out === undefined ? true : out) as T extends void ? true : T;
      } catch (e) {
        toast("error", errorMessage(e));
        return undefined;
      }
    },
    [toast],
  );
}
