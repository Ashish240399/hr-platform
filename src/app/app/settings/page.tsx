"use client";

import * as React from "react";
import { ErrorState, PageHeader, Section } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Switch } from "@/components/ui/form";
import { MODULE_UI } from "@/config/module-ui";
import { useAction } from "@/hooks/use-action";
import type { ApprovalKind, ApproverRole, CompanySettings } from "@/core/domain/types";
import { MODULES } from "@/core/modules/catalog";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Approval chains HR can pick from (ordered steps). */
const CHAINS: { id: string; label: string; steps: ApproverRole[] }[] = [
  { id: "manager", label: "Reporting manager", steps: ["manager"] },
  { id: "manager_hr", label: "Manager → HR", steps: ["manager", "hr_admin"] },
  { id: "manager_finance", label: "Manager → Finance", steps: ["manager", "finance"] },
  { id: "manager_hr_finance", label: "Manager → HR → Finance", steps: ["manager", "hr_admin", "finance"] },
  { id: "hr", label: "HR only", steps: ["hr_admin"] },
  { id: "finance", label: "Finance only", steps: ["finance"] },
];
const FLOW_KINDS: { kind: ApprovalKind; label: string }[] = [
  { kind: "leave", label: "Leave & comp-off" },
  { kind: "expense", label: "Expense claims" },
  { kind: "regularization", label: "Attendance regularization" },
];
const chainId = (steps?: ApproverRole[]) => CHAINS.find((c) => c.steps.join() === (steps?.length ? steps : ["manager"]).join())?.id ?? "manager";

export default function SettingsPage() {
  const { company, user } = useApp();
  if (user?.role !== "hr_admin") return <ErrorState message="Only HR admins can change company settings." />;
  if (!company) return null;
  return <SettingsForm key={company.updatedAt} initial={company.settings} />;
}

function SettingsForm({ initial }: { initial: CompanySettings }) {
  const { company, plan, modules } = useApp();
  const run = useAction();
  const [s, setS] = React.useState<CompanySettings>(initial);
  if (!company) return null;
  const num = (k: keyof CompanySettings) => ({ value: String(s[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value) }) });
  const str = (k: keyof CompanySettings) => ({ value: String(s[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value }) });

  return (
    <>
      <PageHeader title="Company settings" description={company.name} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Work week, shift & payroll" className="lg:col-span-2">
          <div className="space-y-5 p-4">
            <div>
              <p className="mb-2 text-sm font-medium">Working days</p>
              <div className="flex flex-wrap gap-2">
                {DAYS.map((d, i) => {
                  const on = s.workWeek.includes(i);
                  return (
                    <button key={d} aria-pressed={on} onClick={() => setS({ ...s, workWeek: on ? s.workWeek.filter((x) => x !== i) : [...s.workWeek, i].sort() })}
                      className={cn("h-9 w-12 rounded-lg border text-sm", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>{d}</button>
                  );
                })}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Shift start"><Input type="time" {...str("shiftStart")} /></Field>
              <Field label="Shift end"><Input type="time" {...str("shiftEnd")} /></Field>
              <Field label="Late grace (minutes)"><Input type="number" min={0} {...num("graceMinutes")} /></Field>
              <Field label="Currency"><Input {...str("currency")} /></Field>
              <Field label="Time zone"><Input {...str("timezone")} /></Field>
              <Field label="Salary day of month"><Input type="number" min={1} max={28} {...num("payrollDay")} /></Field>
            </div>
            <Button onClick={() => run(() => api.workspace.updateSettings(s), "Settings saved")}>Save settings</Button>
          </div>
        </Section>
        <Section title="Notifications & approvals" className="lg:col-span-2">
          <div className="space-y-5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Email notifications</p>
                <p className="text-xs text-muted-foreground">Send an email for approvals, payslips, documents and other alerts, in addition to the bell.</p>
              </div>
              <Switch label="Email notifications" checked={s.emailNotifications !== false} onChange={(v) => setS({ ...s, emailNotifications: v })} />
            </div>
            <Field label="Notice period (days)" hint="Used for the notice-shortfall recovery in the full & final settlement" className="max-w-xs">
              <Input type="number" min={0} max={180} value={String(s.noticePeriodDays ?? 30)} onChange={(e) => setS({ ...s, noticePeriodDays: Number(e.target.value) })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-3">
              {FLOW_KINDS.map(({ kind, label }) => (
                <Field key={kind} label={`${label} approval`}>
                  <Select value={chainId(s.approvalFlows?.[kind])} onChange={(e) => setS({ ...s, approvalFlows: { ...s.approvalFlows, [kind]: CHAINS.find((c) => c.id === e.target.value)!.steps } })}>
                    {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </Select>
                </Field>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Changes apply to new requests. HR admins can approve any step. Approvers can delegate from their Account page while away.</p>
            <Button onClick={() => run(() => api.workspace.updateSettings(s), "Settings saved")}>Save settings</Button>
          </div>
        </Section>
        <Section title={`Your plan: ${plan?.name}`}>
          <div className="p-4">
            <p className="text-sm text-muted-foreground">{plan?.description}</p>
            <p className="mt-2 text-sm">Seat limit: <b>{plan?.seatLimit}</b></p>
            <p className="mt-4 mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">Modules</p>
            <ul className="space-y-1.5">
              {MODULES.map((m) => {
                const on = modules.includes(m.id);
                const Icon = MODULE_UI[m.id].icon;
                return (
                  <li key={m.id} className={cn("flex items-center gap-2 text-sm", !on && "text-muted-foreground line-through opacity-60")}>
                    <Icon className="size-4" /> {m.name}
                    {company.addOnModules.includes(m.id) && <Badge tone="violet">Add-on</Badge>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-xs text-muted-foreground">Need more modules? Contact your provider to upgrade the plan or add modules.</p>
          </div>
        </Section>
      </div>
    </>
  );
}
