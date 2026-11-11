"use client";

import { PageHeader } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { MODULE_UI } from "@/config/module-ui";
import { useLiveQuery } from "@/hooks/use-live-query";
import { CATEGORY_LABELS, MODULES, ModuleCatalog } from "@/core/modules/catalog";
import { ROLE_LABELS } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function ModuleCatalogPage() {
  const { data } = useLiveQuery(async () => {
    const [plans, overview] = await Promise.all([api.platform.plans(), api.platform.overview()]);
    return { plans, overview };
  });
  if (!data) return <PageSkeleton variant="table" />;
  return (
    <>
      <PageHeader title="Module catalog" description="Every feature the platform can sell. As platform owner you have access to all of them." />
      <div className="grid gap-3 md:grid-cols-2">
        {MODULES.map((m) => {
          const ui = MODULE_UI[m.id];
          const Icon = ui.icon;
          const min = ModuleCatalog.minimumPlanFor(m.id, data.plans);
          const used = data.overview.usage.find((u) => u.id === m.id)?.companies ?? 0;
          return (
            <Card key={m.id} className="p-4">
              <div className="flex items-start gap-3">
                <span className="rounded-lg p-2" style={{ background: `${ui.color}1f`, color: ui.color }}><Icon className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold">{m.name}</p>
                    <Badge>{CATEGORY_LABELS[m.category]}</Badge>
                    {m.core ? <Badge tone="green">Always on</Badge> : <Badge tone="violet">{min ? `From ${min.name}` : "Add-on only"}</Badge>}
                    <Badge tone="blue">{used} companies</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{m.tagline}</p>
                  <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
                    {m.features.map((f) => <li key={f} className="rounded bg-muted px-1.5 py-0.5">{f}</li>)}
                  </ul>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Roles: {m.roles.map((r) => ROLE_LABELS[r]).join(", ")}
                    {m.requires && <> · Requires {m.requires.map((r) => ModuleCatalog.get(r).name).join(", ")}</>}
                  </p>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
