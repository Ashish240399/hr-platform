"use client";

import * as React from "react";
import type { SessionPayload } from "@/api/contract";
import type { Company, ModuleId, Plan, User } from "@/core/domain/types";
import { apiClient } from "@/lib/api/client";
import { errorMessage } from "@/lib/utils";
import { queryCache } from "@/lib/query-cache";
import { ToastProvider } from "./toast";

export interface AppState {
  user?: User;
  impersonator?: User;
  company?: Company;
  plan?: Plan;
  modules: ModuleId[];
  canAccess: (id: ModuleId) => boolean;
  /** Re-reads the session now (it also refreshes after every command). */
  refresh: () => Promise<void>;
}

const getServerVersion = () => 0;

/** Increments on every data change; live queries refetch when it does. */
export function useDataVersion() {
  return React.useSyncExternalStore(apiClient.changes.subscribe, apiClient.changes.getVersion, getServerVersion);
}

const Ctx = React.createContext<AppState | null>(null);

/** Loads the signed-in session from the API and keeps it fresh after every change. */
export function AppProvider({ children }: { children: React.ReactNode }) {
  const version = useDataVersion();
  const [session, setSession] = React.useState<SessionPayload>();
  const [failure, setFailure] = React.useState<string>();
  const [attempt, setAttempt] = React.useState(0);

  const refresh = React.useCallback(async () => {
    try {
      setSession(await apiClient.session(true));
      setFailure(undefined);
    } catch (e) {
      setFailure(errorMessage(e));
    }
  }, []);

  React.useEffect(() => {
    let live = true;
    apiClient.session().then(
      (s) => {
        if (!live) return;
        setSession(s);
        setFailure(undefined);
      },
      (e: unknown) => live && setFailure(errorMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [version, attempt]);

  const state = React.useMemo<AppState | null>(() => {
    if (!session) return null;
    // Cached query results belong to one user (and one impersonated company).
    queryCache.setScope(`${session.user?.id ?? ""}|${session.impersonator?.id ?? ""}|${session.company?.id ?? ""}`);
    const accessible = new Set(session.accessible);
    return { ...session, canAccess: (id) => accessible.has(id), refresh };
  }, [session, refresh]);

  if (!state) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4 text-center">
        {failure ? (
          <>
            <p className="text-sm text-muted-foreground">{failure}</p>
            <button className="text-sm font-medium text-primary underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </>
        ) : (
          <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Loading" />
        )}
      </div>
    );
  }
  return (
    <Ctx.Provider value={state}>
      <ToastProvider>{children}</ToastProvider>
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const v = React.useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
