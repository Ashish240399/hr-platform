"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, BadgeCheck, KeyRound, Pencil } from "lucide-react";
import { ConfirmButton, ErrorState, PageHeader, Section, TempPasswordDialog } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { Avatar } from "@/components/ui/misc";
import { EmployeeDialog } from "@/components/workspace/employee-form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { UserStatus } from "@/core/domain/types";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { humanize, money, ROLE_LABELS } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function EmployeeProfile() {
  const { id } = useParams<{ id: string }>();
  const { user, canAccess } = useApp();
  const people = usePeople();
  const run = useAction();
  const [editing, setEditing] = React.useState(false);
  const [password, setPassword] = React.useState<string>();
  const [extend, setExtend] = React.useState<{ until: string; reason: string }>();
  const hasLeave = canAccess("leave");
  const hasAssets = canAccess("assets");
  const { data, error } = useLiveQuery(async () => {
    const [p, team, departments, designations, locations, timeline] = await Promise.all([
      api.employees.profile(id),
      api.employees.team(),
      api.organization.departments(),
      api.organization.designations(),
      api.organization.locations(),
      api.employees.timeline(id).catch(() => []),
    ]);
    const canSeeDetail = user?.role === "hr_admin" || user?.id === id || team.some((t) => t.id === id);
    const [balances, assets] = await Promise.all([
      hasLeave && canSeeDetail ? api.leave.balances(id) : [],
      hasAssets && canSeeDetail ? api.assets.assets() : [],
    ]);
    return { p, departments, designations, locations, timeline, balances, assets: assets.filter((a) => a.assignedTo === id) };
  }, [id, user?.id, hasLeave, hasAssets]);
  if (error) return <ErrorState message={error} />;
  if (!data) return <PageSkeleton variant="detail" />;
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
    ["Personal email", p.personalEmail ?? "—"],
    ["Blood group", p.bloodGroup ?? "—"],
    ["Marital status", humanize(p.maritalStatus ?? "—")],
    ["Address", p.address ?? "—"],
    ["Emergency contact", p.emergencyContact ?? "—"],
    ["Nominee", p.nomineeName ? `${p.nomineeName}${p.nomineeRelation ? ` (${p.nomineeRelation})` : ""}` : "—"],
  ];
  const mask = (v?: string, keep = 4) => (v ? `${"•".repeat(Math.max(0, v.length - keep))}${v.slice(-keep)}` : "—");
  const sensitive: [string, React.ReactNode][] = [
    ["Annual CTC", money(p.annualCtc)],
    ["Bank", p.bankName ?? "—"],
    ["Bank account", mask(p.bankAccount)],
    ["IFSC", p.ifsc ?? "—"],
    ["PAN", p.pan ? `${p.pan.slice(0, 2)}•••••${p.pan.slice(-2)}` : "—"],
    ["Aadhaar", mask(p.aadhaar)],
    ["UAN", p.uan ?? "—"],
    ["ESIC", p.esicNumber ?? "—"],
  ];
  const probationDue = p.probationEndsAt && !p.confirmedAt;

  const dl = (items: [string, React.ReactNode][]) => (
    <dl className="grid gap-x-6 gap-y-3 p-4 text-sm sm:grid-cols-2">
      {items.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words">{v}</dd></div>)}
    </dl>
  );

  return (
    <>
      <Link href="/app/employees" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Employees</Link>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Avatar name={p.name} photoFileId={p.photoFileId} className="size-16 text-lg" />
        <div className="min-w-0 flex-1">
          <PageHeader title={p.name} description={`${find(data.designations, p.designationId)} · ${find(data.departments, p.departmentId)}`} />
          <div className="-mt-3 flex flex-wrap gap-2"><Badge>{ROLE_LABELS[p.role]}</Badge><StatusBadge status={p.status} />{p.confirmedAt ? <Badge tone="green">Confirmed</Badge> : p.probationEndsAt ? <Badge tone="amber">On probation</Badge> : null}</div>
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
          {p.annualCtc !== undefined && <Section title="Compensation, bank & statutory (restricted)">{dl(sensitive)}</Section>}
          {data.timeline.length > 0 && (
            <Section title="Employment history">
              <Paginated items={data.timeline} label="events">{(pageItems) => (
                <ol className="relative space-y-4 p-4 pl-8 before:absolute before:top-5 before:bottom-5 before:left-[18px] before:w-px before:bg-border">
                  {pageItems.map((e) => (
                    <li key={e.id} className="relative text-sm">
                      <span className="absolute top-1.5 -left-[18px] size-2.5 rounded-full bg-primary" />
                      <p className="font-medium">{humanize(e.type)} <span className="font-normal text-muted-foreground">· {formatDate(e.effectiveDate)}</span></p>
                      <p className="text-muted-foreground">{e.details}</p>
                    </li>
                  ))}
                </ol>
              )}</Paginated>
            </Section>
          )}
        </div>
        <div className="space-y-5">
          {(probationDue || p.confirmedAt) && (
            <Section title="Probation">
              <div className="space-y-3 p-4 text-sm">
                {p.confirmedAt ? <p className="flex items-center gap-2"><BadgeCheck className="size-4 text-success" /> Confirmed on {formatDate(p.confirmedAt)}</p> : (
                  <p>Probation {p.probationEndsAt! < today() ? "ended" : "ends"} on <b>{formatDate(p.probationEndsAt)}</b>.</p>
                )}
                {isHr && !p.confirmedAt && (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="success" onClick={() => run(() => api.employees.confirmProbation(id), "Employment confirmed")}><BadgeCheck /> Confirm</Button>
                    <Button size="sm" variant="outline" onClick={() => setExtend({ until: shiftDays(p.probationEndsAt ?? today(), 90), reason: "" })}>Extend</Button>
                  </div>
                )}
              </div>
            </Section>
          )}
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
              <Paginated items={reports} label="people">{(pageItems) => (
                <ul className="divide-y">{pageItems.map((r) => <li key={r.id}><Link href={`/app/employees/${r.id}`} className="flex items-center gap-2 px-4 py-2 text-sm hover:bg-muted"><Avatar name={r.name} photoFileId={r.photoFileId} className="size-7" />{r.name}</Link></li>)}</ul>
              )}</Paginated>
            </Section>
          )}
          {data.assets.length > 0 && (
            <Section title="Assets">
              <Paginated items={data.assets} label="assets">{(pageItems) => (
                <ul className="divide-y">{pageItems.map((a) => <li key={a.id} className="px-4 py-2 text-sm">{a.name} <span className="text-xs text-muted-foreground">{a.serialNo}</span></li>)}</ul>
              )}</Paginated>
            </Section>
          )}
        </div>
      </div>
      {editing && <EmployeeDialog open onClose={() => setEditing(false)} employee={p} />}
      <TempPasswordDialog password={password} email={p.email} onClose={() => setPassword(undefined)} />
      <Dialog open={!!extend} onClose={() => setExtend(undefined)} title="Extend probation"
        footer={<><Button variant="outline" onClick={() => setExtend(undefined)}>Cancel</Button><Button disabled={!extend || extend.reason.trim().length < 5} onClick={async () => { if (extend && (await run(() => api.employees.extendProbation(id, extend.until, extend.reason), "Probation extended"))) setExtend(undefined); }}>Extend</Button></>}>
        {extend && (
          <div className="grid gap-4">
            <Field label="New end date"><Input type="date" min={p.probationEndsAt} value={extend.until} onChange={(e) => setExtend({ ...extend, until: e.target.value })} /></Field>
            <Field label="Reason" hint="Shared with the employee"><Input value={extend.reason} onChange={(e) => setExtend({ ...extend, reason: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </>
  );
}
