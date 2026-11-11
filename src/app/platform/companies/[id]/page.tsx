"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, LogIn, Trash2 } from "lucide-react";
import { ConfirmButton, PageHeader, Section, StatCard } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Switch } from "@/components/ui/form";
import { MODULE_UI } from "@/config/module-ui";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import type { CompanyStatus } from "@/core/domain/types";
import { CATEGORY_LABELS, MODULES, ModuleCatalog, type ModuleCategory } from "@/core/modules/catalog";
import { formatDate } from "@/core/infrastructure/dates";
import { money } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function CompanyDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const run = useAction();
  const { data, error } = useLiveQuery(async () => {
    const [company, plans] = await Promise.all([api.platform.company(id), api.platform.plans()]);
    return { m: await api.platform.metrics(company), plans };
  }, [id]);
  const [edit, setEdit] = React.useState<{ name: string; contactEmail: string; industry: string }>();

  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!data) return <PageSkeleton variant="detail" />;
  const { m, plans } = data;
  const c = m.company;

  return (
    <>
      <Link href="/platform/companies" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Companies</Link>
      <PageHeader
        title={c.name}
        description={`${c.industry} · ${c.country} · created ${formatDate(c.createdAt.slice(0, 10))}`}
        actions={
          <Button variant="outline" disabled={c.status === "suspended"} onClick={async () => { if ((await run(() => api.auth.impersonate(c.id))) !== undefined) router.push("/app"); }}>
            <LogIn /> Open workspace as HR admin
          </Button>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Plan" value={m.plan?.name ?? "—"} hint={`₹${m.plan?.pricePerEmployee}/employee/month`} />
        <StatCard label="Seats used" value={`${m.employees} / ${m.seatLimit}`} />
        <StatCard label="Modules on" value={m.modules.length} hint={`${c.addOnModules.length} add-on(s)`} />
        <StatCard label="MRR" value={money(m.mrr)} hint={c.status !== "active" ? "Not billed while not active" : undefined} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <Section title="Subscription">
            <div className="space-y-4 p-4">
              <Field label="Plan" hint="Downgrading removes modules the new plan does not include.">
                <Select value={c.planId} onChange={(e) => run(() => api.platform.setPlan(c.id, e.target.value), "Plan updated")}>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name} (₹{p.pricePerEmployee}, {p.seatLimit} seats)</option>)}
                </Select>
              </Field>
              <Field label="Status">
                <Select value={c.status} onChange={(e) => run(() => api.platform.setStatus(c.id, e.target.value as CompanyStatus), "Status updated")}>
                  <option value="active">Active</option>
                  <option value="trial">Trial</option>
                  <option value="suspended">Suspended (blocks sign-in)</option>
                </Select>
              </Field>
              {c.status === "trial" && c.trialEndsAt && <p className="text-xs text-muted-foreground">Trial ends {formatDate(c.trialEndsAt)}</p>}
            </div>
          </Section>
          <Section title="Company profile" actions={!edit && <Button size="sm" variant="outline" onClick={() => setEdit({ name: c.name, contactEmail: c.contactEmail, industry: c.industry })}>Edit</Button>}>
            {edit ? (
              <div className="space-y-3 p-4">
                <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
                <Field label="Industry"><Input value={edit.industry} onChange={(e) => setEdit({ ...edit, industry: e.target.value })} /></Field>
                <Field label="Contact email"><Input value={edit.contactEmail} onChange={(e) => setEdit({ ...edit, contactEmail: e.target.value })} /></Field>
                <div className="flex gap-2">
                  <Button size="sm" onClick={async () => { if (await run(() => api.platform.updateCompany(c.id, edit), "Saved")) setEdit(undefined); }}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(undefined)}>Cancel</Button>
                </div>
              </div>
            ) : (
              <dl className="space-y-2 p-4 text-sm">
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Workspace</dt><dd>{c.slug}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Contact</dt><dd className="truncate">{c.contactEmail}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Template</dt><dd className="capitalize">{c.template}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Status</dt><dd><StatusBadge status={c.status} /></dd></div>
              </dl>
            )}
          </Section>
          <Card className="border-danger/40 p-4">
            <p className="text-sm font-semibold text-danger">Danger zone</p>
            <p className="mt-1 mb-3 text-xs text-muted-foreground">Deletes the company, its users and every record it owns.</p>
            <ConfirmButton variant="danger" size="sm" title={`Delete ${c.name}?`} confirmLabel="Delete permanently"
              onConfirm={async () => { const r = await run(() => api.platform.deleteCompany(c.id), "Company deleted"); if (r !== undefined) router.push("/platform/companies"); return r; }}>
              <Trash2 /> Delete company
            </ConfirmButton>
          </Card>
        </div>

        <Section title="Modules" className="lg:col-span-2">
          <p className="border-b px-4 py-2.5 text-xs text-muted-foreground">
            Modules in the <b>{m.plan?.name}</b> plan can be switched on or off. Switching on a module outside the plan grants it as a paid <b>add-on</b>. Requirements are enabled automatically; disabling cascades to modules that depend on it.
          </p>
          {(Object.keys(CATEGORY_LABELS) as ModuleCategory[]).map((cat) => {
            const items = MODULES.filter((x) => x.category === cat);
            return (
              <div key={cat} className="border-b last:border-0">
                <p className="bg-muted/50 px-4 py-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{CATEGORY_LABELS[cat]}</p>
                <ul className="divide-y">
                  {items.map((mod) => {
                    const Icon = MODULE_UI[mod.id].icon;
                    const on = m.modules.includes(mod.id);
                    const inPlan = ModuleCatalog.planIncludes(m.plan, mod.id);
                    const addOn = c.addOnModules.includes(mod.id);
                    const min = ModuleCatalog.minimumPlanFor(mod.id, plans);
                    return (
                      <li key={mod.id} className="flex items-center gap-3 px-4 py-2.5">
                        <Icon className="size-4 shrink-0" style={{ color: MODULE_UI[mod.id].color }} />
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                            {mod.name}
                            {mod.core && <Badge>Core</Badge>}
                            {addOn && <Badge tone="violet">Add-on</Badge>}
                            {!inPlan && !addOn && <Badge tone="amber">{min ? `${min.name}+` : "Not in any plan"}</Badge>}
                            {mod.requires && <span className="text-[11px] font-normal text-muted-foreground">needs {mod.requires.map((r) => ModuleCatalog.get(r).name).join(", ")}</span>}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{mod.tagline}</p>
                        </div>
                        <Switch label={`${mod.name} for ${c.name}`} checked={on} disabled={mod.core}
                          onChange={(v) => run(() => api.platform.setModule(c.id, mod.id, v), v ? (inPlan ? `${mod.name} enabled` : `${mod.name} granted as add-on`) : `${mod.name} disabled`)} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </Section>
      </div>
    </>
  );
}
