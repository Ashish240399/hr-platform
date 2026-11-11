"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, KeyRound, Pencil } from "lucide-react";
import { ConfirmButton, ErrorState, PageHeader, Section, TempPasswordDialog } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { Avatar } from "@/components/ui/misc";
import { EmployeeDialog } from "@/components/workspace/employee-form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { UserStatus } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { humanize, money, ROLE_LABELS } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

export default function EmployeeProfile() {
  const { id } = useParams<{ id: string }>();
  const { user, canAccess } = useApp();
  const people = usePeople();
  const run = useAction();
  const [editing, setEditing] = React.useState(false);
  const [password, setPassword] = React.useState<string>();
  const hasLeave = canAccess("leave");
  const hasAssets = canAccess("assets");
  const { data, error } = useLiveQuery(async () => {
    const [p, team, departments, designations, locations] = await Promise.all([
      api.employees.profile(id),
      api.employees.team(),
      api.organization.departments(),
      api.organization.designations(),
      api.organization.locations(),
    ]);
    const canSeeDetail = user?.role === "hr_admin" || user?.id === id || team.some((t) => t.id === id);
    const [balances, assets] = await Promise.all([
      hasLeave && canSeeDetail ? api.leave.balances(id) : [],
      hasAssets && canSeeDetail ? api.assets.assets() : [],
    ]);
    return { p, departments, designations, locations, balances, assets: assets.filter((a) => a.assignedTo === id) };
  }, [id, user?.id, hasLeave, hasAssets]);
  if (error) return <ErrorState message={error} />;
  if (!data) return null;
  const { p } = data;
  const reports = people.all.filter((u) => u.managerId === id && u.status !== "exited");
  const isHr = user?.role === "hr_admin";
  const isSelf = user?.id === id;
  const find = <T extends { id: string; name: string }>(xs: T[], v?: string) => xs.find((x) => x.id === v)?.name ?? "—";

  const rows: [string, React.ReactNode][] = [
    ["Employee ID", p.employeeCode],
    ["Email", p.email],
    ["Department", find(data.departments, p.departmentId)],
    ["Designation", find(data.designations, p.designationId)],
    ["Location", find(data.locations, p.locationId)],
    ["Reports to", p.managerId ? <Link className="text-primary hover:underline" href={`/app/employees/${p.managerId}`}>{people.name(p.managerId)}</Link> : "—"],
    ["Joined", formatDate(p.joiningDate)],
    ["Employment type", humanize(p.employmentType)],
    ...(p.probationEndsAt ? ([["Probation ends", formatDate(p.probationEndsAt)]] as [string, React.ReactNode][]) : []),
    ["Phone", p.phone ?? "—"],
  ];
  const personal: [string, React.ReactNode][] = [
    ["Date of birth", formatDate(p.dateOfBirth)],
    ["Gender", humanize(p.gender ?? "—")],
    ["Emergency contact", p.emergencyContact ?? "—"],
  ];
  const sensitive: [string, React.ReactNode][] = [
    ["Annual CTC", money(p.annualCtc)],
    ["Bank account", p.bankAccount ? `••••${p.bankAccount.slice(-4)}` : "—"],
    ["PAN", p.pan ? `${p.pan.slice(0, 2)}•••••${p.pan.slice(-2)}` : "—"],
  ];

  const dl = (items: [string, React.ReactNode][]) => (
    <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>)}
    </dl>
  );

  return (
    <>
      <Link href="/app/employees" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Employees</Link>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Avatar name={p.name} className="size-16 text-lg" />
        <div className="min-w-0 flex-1">
          <PageHeader title={p.name} description={`${find(data.designations, p.designationId)} · ${find(data.departments, p.departmentId)}`} />
          <div className="-mt-3 flex flex-wrap gap-2"><Badge>{ROLE_LABELS[p.role]}</Badge><StatusBadge status={p.status} /></div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(isHr || isSelf) && <Button variant="outline" onClick={() => setEditing(true)}><Pencil /> Edit</Button>}
          {isHr && !isSelf && (
            <ConfirmButton variant="outline" title="Issue a temporary password?" description="Their current password stops working." confirmLabel="Issue" onConfirm={async () => { const r = await run(() => api.employees.resetPassword(id)); if (r) setPassword(r); return r; }}>
              <KeyRound /> Reset password
            </ConfirmButton>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title="Employment">{dl(rows)}</Section>
          {p.dateOfBirth !== undefined || isSelf || isHr ? <Section title="Personal">{dl(personal)}</Section> : null}
          {p.annualCtc !== undefined && <Section title="Compensation (restricted)">{dl(sensitive)}</Section>}
        </div>
        <div className="space-y-5">
          {isHr && !isSelf && (
            <Section title="Account status">
              <div className="p-4">
                <Select value={p.status} aria-label="Status" onChange={(e) => run(() => api.employees.update(id, { status: e.target.value as UserStatus }), "Status updated")}>
                  {["active", "invited", "on_notice", "exited", "disabled"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                </Select>
                <p className="mt-2 text-xs text-muted-foreground">Exited and disabled accounts cannot sign in and free up a seat.</p>
              </div>
            </Section>
          )}
          {data.balances.length > 0 && (
            <Section title="Leave balance">
              <ul className="divide-y">{data.balances.map((b) => <li key={b.type.id} className="flex justify-between px-4 py-2 text-sm"><span>{b.type.name}</span><span className="font-medium">{b.available} / {b.quota}</span></li>)}</ul>
            </Section>
          )}
          {reports.length > 0 && (
            <Section title={`Direct reports (${reports.length})`}>
              <ul className="divide-y">{reports.map((r) => <li key={r.id}><Link href={`/app/employees/${r.id}`} className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted"><Avatar name={r.name} className="size-7" />{r.name}</Link></li>)}</ul>
            </Section>
          )}
          {data.assets.length > 0 && (
            <Section title="Assets">
              <ul className="divide-y">{data.assets.map((a) => <li key={a.id} className="px-4 py-2 text-sm">{a.name} <span className="text-xs text-muted-foreground">{a.serialNo}</span></li>)}</ul>
            </Section>
          )}
        </div>
      </div>
      {editing && <EmployeeDialog open onClose={() => setEditing(false)} employee={p} />}
      <TempPasswordDialog password={password} email={p.email} onClose={() => setPassword(undefined)} />
    </>
  );
}
