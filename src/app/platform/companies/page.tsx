"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { EmptyState, PageHeader, TempPasswordDialog, useForm } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useDebouncedValue, usePagedQuery } from "@/hooks/use-pagination";
import { DataPagination } from "@/components/shared/data-pagination";
import type { CompanyTemplateId, ModuleId } from "@/core/domain/types";
import { COMPANY_TEMPLATES, MODULES, ModuleCatalog } from "@/core/modules/catalog";
import { money } from "@/lib/utils";
import { api } from "@/lib/api/client";

export default function CompaniesPage() {
  const [q, setQ] = React.useState("");
  const [open, setOpen] = React.useState(false);
  const search = useDebouncedValue(q);
  const { data, pager } = usePagedQuery(
    async (req) => {
      const page = await api.paged.platform.companies(req);
      return { ...page, items: await Promise.all(page.items.map((c) => api.platform.metrics(c))) };
    },
    { q: search, searchIn: ["name", "slug", "industry"] },
    [search],
  );
  const list = data?.items ?? [];

  return (
    <>
      <PageHeader title="Companies" description="Every tenant on the platform." actions={<Button onClick={() => setOpen(true)}><Plus /> New company</Button>} />
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
        <Input placeholder="Search companies" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search companies" />
      </div>
      {data && list.length === 0 && <Card><EmptyState title="No companies found" /></Card>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.map((m) => (
          <Link key={m.company.id} href={`/platform/companies/${m.company.id}`}>
            <Card className="h-full p-4 transition hover:border-primary">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{m.company.name}</p>
                  <p className="text-xs text-muted-foreground">{m.company.industry} · {m.company.slug}</p>
                </div>
                <StatusBadge status={m.company.status} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <Badge tone="violet">{m.plan?.name}</Badge>
                <Badge>{m.employees}/{m.seatLimit} seats</Badge>
                <Badge>{m.modules.length} modules</Badge>
                <Badge tone="green">{money(m.mrr)}/mo</Badge>
              </div>
            </Card>
          </Link>
        ))}
      </div>
      {pager.total > 0 && <Card className="mt-4"><DataPagination {...pager} label="companies" className="border-t-0" /></Card>}
      <CreateCompanyDialog open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function CreateCompanyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const run = useAction();
  const plans = useLiveQuery(() => api.platform.plans()).data ?? [];
  const [step, setStep] = React.useState(0);
  const [created, setCreated] = React.useState<{ password: string; email: string }>();
  const form = useForm({
    name: "", industry: "Technology", country: "India", contactEmail: "",
    template: "startup" as CompanyTemplateId, planId: "starter", status: "trial" as "trial" | "active",
    adminName: "", adminEmail: "",
  });
  const [modules, setModules] = React.useState<ModuleId[]>(COMPANY_TEMPLATES[0].modules);
  const plan = plans.find((p) => p.id === form.values.planId);

  const chooseTemplate = (id: CompanyTemplateId) => {
    const t = COMPANY_TEMPLATES.find((x) => x.id === id)!;
    form.set("template", id);
    form.set("planId", t.recommendedPlan);
    setModules(t.modules);
  };

  const close = () => {
    setStep(0);
    form.reset();
    setModules(COMPANY_TEMPLATES[0].modules);
    onClose();
  };

  const submit = async () => {
    const r = await run(() => api.platform.createCompany({ ...form.values, modules }), "Company created");
    if (r) {
      setCreated({ password: r.temporaryPassword, email: r.admin.email });
      close();
    }
  };

  const optional = MODULES.filter((m) => !m.core);
  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        wide
        title="Onboard a company"
        description={`Step ${step + 1} of 3 — ${["Company details", "Template & plan", "Modules"][step]}`}
        footer={
          <>
            {step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
            {step < 2 ? (
              <Button onClick={() => setStep(step + 1)} disabled={step === 0 && (!form.values.name || !form.values.adminEmail || !form.values.adminName || !form.values.contactEmail)}>Next</Button>
            ) : (
              <Button onClick={submit}>Create company</Button>
            )}
          </>
        }
      >
        {step === 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name"><Input {...form.bind("name")} /></Field>
            <Field label="Industry"><Input {...form.bind("industry")} /></Field>
            <Field label="Country"><Input {...form.bind("country")} /></Field>
            <Field label="Billing / contact email"><Input type="email" {...form.bind("contactEmail")} /></Field>
            <Field label="First HR admin — name"><Input {...form.bind("adminName")} /></Field>
            <Field label="First HR admin — email" hint="Gets a temporary password"><Input type="email" {...form.bind("adminEmail")} /></Field>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-5">
            <div className="grid gap-2 sm:grid-cols-2">
              {COMPANY_TEMPLATES.map((t) => (
                <button key={t.id} onClick={() => chooseTemplate(t.id)} className={`rounded-xl border p-3 text-left ${form.values.template === t.id ? "border-primary bg-accent/50" : "hover:bg-muted"}`}>
                  <p className="text-sm font-medium">{t.name}</p>
                  <p className="text-xs text-muted-foreground">{t.description}</p>
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Plan">
                <Select {...form.bind("planId")}>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — ₹{p.pricePerEmployee}/employee, {p.seatLimit} seats</option>)}
                </Select>
              </Field>
              <Field label="Start as">
                <Select {...form.bind("status")}>
                  <option value="trial">14-day trial</option>
                  <option value="active">Active (billing)</option>
                </Select>
              </Field>
            </div>
          </div>
        )}
        {step === 2 && (
          <div>
            <p className="mb-3 text-sm text-muted-foreground">Core HR (home, employees, organization) is always included. Modules outside the <b>{plan?.name}</b> plan are locked — upgrade the plan or grant them later as add-ons.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {optional.map((m) => {
                const inPlan = ModuleCatalog.planIncludes(plan, m.id);
                return (
                  <div key={m.id} className={`rounded-lg border px-3 py-2 ${inPlan ? "" : "opacity-50"}`}>
                    <Checkbox
                      checked={inPlan && modules.includes(m.id)}
                      onChange={(v) => inPlan && setModules(ModuleCatalog.toggle(modules, m.id, v))}
                      label={<span><span className="font-medium">{m.name}</span>{!inPlan && <span className="ml-1 text-xs">(not in plan)</span>}</span>}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Dialog>
      <TempPasswordDialog password={created?.password} email={created?.email} onClose={() => setCreated(undefined)} />
    </>
  );
}
