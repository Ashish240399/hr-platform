"use client";

import * as React from "react";
import { Archive, Check, Pencil, Plus } from "lucide-react";
import { ConfirmButton, PageHeader, useForm } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Switch } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import type { Plan } from "@/core/domain/types";
import { CATEGORY_LABELS, MODULES, ModuleCatalog, type ModuleCategory } from "@/core/modules/catalog";
import { api } from "@/lib/api/client";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function PlansPage() {
  const run = useAction();
  const { data } = useLiveQuery(async () => {
    const [plans, companies] = await Promise.all([api.platform.plans(), api.platform.companies()]);
    return { plans, usage: Object.fromEntries(companies.map((c) => [c.id, c.planId])) };
  });
  const [editing, setEditing] = React.useState<Plan | "new">();
  if (!data) return <PageSkeleton variant="cards" />;
  const { plans } = data;
  const count = (id: string) => Object.values(data.usage).filter((p) => p === id).length;

  return (
    <>
      <PageHeader
        title="Plans & pricing"
        description="Decide which modules each plan includes. Changes apply instantly to every company on the plan."
        actions={<Button onClick={() => setEditing("new")}><Plus /> New plan</Button>}
      />
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {plans.map((p) => (
          <Card key={p.id} className={`p-4 ${p.highlighted ? "ring-2 ring-primary" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{p.name}</p>
                <p className="text-xs text-muted-foreground">{p.description}</p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}><Pencil /></Button>
                <ConfirmButton variant="ghost" size="icon" aria-label={`Archive ${p.name}`} title={`Archive ${p.name}?`} confirmLabel="Archive" onConfirm={() => run(() => api.platform.archivePlan(p.id), "Plan archived")}>
                  <Archive />
                </ConfirmButton>
              </div>
            </div>
            <p className="mt-3 text-2xl font-bold">₹{p.pricePerEmployee}<span className="text-xs font-normal text-muted-foreground"> /employee/month</span></p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge>{p.seatLimit.toLocaleString("en-IN")} seats</Badge>
              <Badge tone="violet">{p.modules.length} modules</Badge>
              <Badge tone="blue">{count(p.id)} companies</Badge>
            </div>
          </Card>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th className="sticky left-0 bg-card px-4 py-3 text-left font-medium">Module</th>
                {plans.map((p) => <th key={p.id} className="px-4 py-3 text-center font-medium whitespace-nowrap">{p.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(CATEGORY_LABELS) as ModuleCategory[]).map((cat) => (
                <React.Fragment key={cat}>
                  <tr className="bg-muted/50"><td colSpan={plans.length + 1} className="px-4 py-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{CATEGORY_LABELS[cat]}</td></tr>
                  {MODULES.filter((m) => m.category === cat).map((m) => (
                    <tr key={m.id} className="border-b last:border-0">
                      <td className="sticky left-0 bg-card px-4 py-2">
                        <p className="font-medium">{m.name}</p>
                        <p className="hidden text-xs text-muted-foreground sm:block">{m.tagline}</p>
                      </td>
                      {plans.map((p) => (
                        <td key={p.id} className="px-4 py-2 text-center">
                          {m.core ? (
                            <Check className="mx-auto size-4 text-success" aria-label="Always included" />
                          ) : (
                            <span className="inline-flex"><Switch label={`${m.name} in ${p.name}`} checked={p.modules.includes(m.id)} onChange={(v) => run(() => api.platform.setPlanModule(p.id, m.id, v), `${m.name} ${v ? "added to" : "removed from"} ${p.name}`)} /></span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <PlanDialog plan={editing} onClose={() => setEditing(undefined)} />
    </>
  );
}

function PlanDialog({ plan, onClose }: { plan?: Plan | "new"; onClose: () => void }) {
  const run = useAction();
  const isNew = plan === "new";
  const form = useForm({ name: "", description: "", price: "0", seats: "100" });
  React.useEffect(() => {
    if (plan && plan !== "new") form.reset({ name: plan.name, description: plan.description, price: String(plan.pricePerEmployee), seats: String(plan.seatLimit) });
    else form.reset({ name: "", description: "", price: "149", seats: "200" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);
  const save = async () => {
    const input = { name: form.values.name, description: form.values.description, pricePerEmployee: Number(form.values.price), seatLimit: Number(form.values.seats) };
    const r = isNew
      ? await run(() => api.platform.createPlan({ ...input, modules: ModuleCatalog.resolve([]) }), "Plan created")
      : await run(() => api.platform.updatePlan((plan as Plan).id, input), "Plan saved");
    if (r) onClose();
  };
  return (
    <Dialog open={!!plan} onClose={onClose} title={isNew ? "New plan" : "Edit plan"} description={isNew ? "Starts with core modules; pick the rest in the matrix." : undefined}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={save}>Save</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2"><Input {...form.bind("name")} /></Field>
        <Field label="Description" className="sm:col-span-2"><Input {...form.bind("description")} /></Field>
        <Field label="Price per employee / month (₹)"><Input type="number" min={0} {...form.bind("price")} /></Field>
        <Field label="Seat limit"><Input type="number" min={1} {...form.bind("seats")} /></Field>
      </div>
    </Dialog>
  );
}
