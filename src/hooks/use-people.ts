"use client";

import * as React from "react";
import type { SafeUser } from "@/core/services/people";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { useLiveQuery } from "./use-live-query";

/** Company directory with lookup by id; shared by most pages. */
export function usePeople() {
  const { user } = useApp();
  const hasCompany = !!user?.companyId;
  const { data } = useLiveQuery(async () => (hasCompany ? api.employees.directory(true) : []), [user?.id, hasCompany]);
  return React.useMemo(() => {
    const list = data ?? [];
    const byId = new Map<string, SafeUser>(list.map((u) => [u.id, u]));
    return {
      all: list,
      active: list.filter((u) => u.status !== "exited" && u.status !== "disabled"),
      byId,
      name: (id?: string) => (id ? byId.get(id)?.name ?? "Unknown" : "—"),
    };
  }, [data]);
}
