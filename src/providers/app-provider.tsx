"use client";

import * as React from "react";
import { createContainer, type ServiceContainer } from "@/core/container";
import type { Company, ModuleId, Plan, User } from "@/core/domain/types";
import { ToastProvider } from "./toast";

export interface AppState {
  services: ServiceContainer;
  user?: User;
  impersonator?: User;
  company?: Company;
  plan?: Plan;
  modules: ModuleId[];
  canAccess: (id: ModuleId) => boolean;
}

/* ------------------------------------------------------------------ */
/* Browser-only store: one container per tab, shared by every layout. */
/* ------------------------------------------------------------------ */

let services: ServiceContainer | null = null;
let snap: AppState | null = null;
let version = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function snapshot(s: ServiceContainer): AppState {
  const user = s.auth.current();
  const company = s.ctx.company();
  return {
    services: s,
    user,
    impersonator: s.auth.impersonator(),
    company,
    plan: s.ctx.plan(company),
    modules: s.ctx.effectiveModules(),
    canAccess: (id) => s.ctx.canAccess(id),
  };
}

function getServices(): ServiceContainer {
  if (services) return services;
  const s = createContainer("local");
  services = s;
  s.bus.subscribe((e) => {
    version++;
    if (e.collection === "*" || e.collection === "users" || e.collection === "companies" || e.collection === "plans") snap = snapshot(s);
    notify();
  });
  // Another tab changed storage: drop caches and refresh.
  window.addEventListener("storage", (e) => {
    if (!e.key?.startsWith("peoplix:")) return;
    s.repos.invalidateAll();
    s.bus.emit({ collection: "*", type: "reset" });
  });
  return s;
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};
const getSnapshot = () => (snap ??= snapshot(getServices()));
const getServerSnapshot = () => null;
const getVersion = () => version;
const getServerVersion = () => 0;

/** Increments on every data change; used by live queries. */
export function useDataVersion() {
  return React.useSyncExternalStore(subscribe, getVersion, getServerVersion);
}

const Ctx = React.createContext<AppState | null>(null);

/** Holds the service container (browser storage driver) and the session. */
export function AppProvider({ children }: { children: React.ReactNode }) {
  const state = React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  if (!state) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Loading" />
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

export const useServices = () => useApp().services;
