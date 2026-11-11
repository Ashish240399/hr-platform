"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, useForm } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Progress, Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { ExportButton } from "@/components/workspace/files";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { ApprovalState, LeaveType } from "@/core/domain/types";
import { daysInMonth, formatDate, formatMonth, shiftDays, today, weekday } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { forDevice } from "@/config/mobile";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageSkeleton } from "@/components/shared/page-skeleton";

type Tab = "mine" | "approvals" | "compoff" | "calendar" | "holidays" | "policies";
type TypeForm = Omit<LeaveType, "id" | "createdAt" | "updatedAt" | "companyId" | "archived" | "isCompOff">;

const STEP_LABEL: Record<string, string> = { manager: "Manager", hr_admin: "HR", finance: "Finance" };
/** "Pending · HR (2/2)" for multi-step chains. */
function stepLabel(status: string, approval?: ApprovalState) {
  if (status !== "pending" || !approval || approval.steps.length < 2) return undefined;
  return `Pending · ${STEP_LABEL[approval.steps[approval.current]]} (${approval.current + 1}/${approval.steps.length})`;
}

const NEW_TYPE: TypeForm = { name: "", code: "", annualQuota: 12, paid: true, carryForward: false, color: "#6366f1", accrual: "upfront", prorate: true, encashable: false };

export default function LeavePage() {
  const { user, canAccess } = useApp();
  const people = usePeople();
  const run = useAction();
  const isMobile = useIsMobile();
  const [picked, setTab] = React.useState<Tab>("mine");
  const [applying, setApplying] = React.useState(false);
  const [claiming, setClaiming] = React.useState(false);
  const [typeEdit, setTypeEdit] = React.useState<{ id?: string; system?: boolean; v: TypeForm }>();
  const [holiday, setHoliday] = React.useState<{ name: string; date: string; optional: boolean; locationId: string }>();
  const t = today();
  const [calMonth, setCalMonth] = React.useState(t.slice(0, 7));
  const apply = useForm({ leaveTypeId: "", from: t, to: t, halfDay: false, reason: "" });
  const comp = useForm({ workedOn: shiftDays(t, -1), halfDay: false, reason: "" });
  const isHr = user?.role === "hr_admin";
  const { from, to, halfDay } = apply.values;
  const validRange = !!from && !!to && to >= from;
  const hasOrg = canAccess("organization");

  const { data } = useLiveQuery(async () => {
    const [balances, types, allTypes, requests, holidays, isApprover, compOffs, locations] = await Promise.all([
      api.leave.balances(),
      api.leave.types(),
      api.leave.types(true),
      api.leave.requests(),
      api.leave.holidays(),
      api.employees.isManagerOfAnyone(),
      api.leave.compOffs(),
      hasOrg ? api.organization.locations() : [],
    ]);
    return { balances, types, allTypes, requests, holidays, isApprover, compOffs, locations };
  }, [user?.id, hasOrg]);
  const { data: calendar } = useLiveQuery(() => (picked === "calendar" ? api.leave.calendar(calMonth) : Promise.resolve([])), [picked, calMonth]);
  const { data: requestedDays } = useLiveQuery(
    async () => (validRange && applying ? api.leave.countDays(from, to, halfDay) : 0),
    [from, to, halfDay, validRange, applying],
  );
  if (!data || !user) return <PageSkeleton variant="dashboard" />;
  const isApprover = data.isApprover;
  const typeName = (id: string) => data.allTypes.find((x) => x.id === id);
  const mine = data.requests.filter((r) => r.userId === user.id);
  const team = data.requests.filter((r) => r.userId !== user.id);
  const waiting = team.filter((r) => r.awaitingMe);
  const compWaiting = data.compOffs.filter((c) => c.awaitingMe);
  const myComp = data.compOffs.filter((c) => c.userId === user.id);
  const days = requestedDays ?? 0;
  const locName = (id?: string) => data.locations.find((l) => l.id === id)?.name;
  const applicable = data.balances.filter((b) => !b.type.isCompOff || b.available > 0 || b.pending > 0);

  const tabs = forDevice("leave", [
    { id: "mine" as const, label: "My leave" },
    ...(isApprover ? [{ id: "approvals" as const, label: "Approvals", count: waiting.length + compWaiting.length }] : []),
    { id: "compoff" as const, label: "Comp-off" },
    { id: "calendar" as const, label: "Team calendar" },
    { id: "holidays" as const, label: "Holidays" },
    ...(isHr ? [{ id: "policies" as const, label: "Leave types" }] : []),
  ], isMobile);
  const tab = tabs.some((x) => x.id === picked) ? picked : "mine";

  const setType = (patch: Partial<TypeForm>) => typeEdit && setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, ...patch } });

  return (
    <>
      <PageHeader title="Leave" actions={<>
        <Button variant="outline" onClick={() => { comp.reset({ workedOn: shiftDays(t, -1), halfDay: false, reason: "" }); setClaiming(true); }}>Claim comp-off</Button>
        <Button onClick={() => { apply.reset({ leaveTypeId: applicable[0]?.type.id ?? "", from: t, to: t, halfDay: false, reason: "" }); setApplying(true); }}><Plus /> Apply leave</Button>
      </>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>

      {tab === "mine" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {data.balances.filter((b) => !b.type.isCompOff || b.quota > 0).map((b) => (
              <Card key={b.type.id} className="p-4">
                <p className="text-xs text-muted-foreground">{b.type.name}</p>
                <p className="mt-1 text-2xl font-semibold">{b.type.paid ? b.available : b.used}<span className="text-sm font-normal text-muted-foreground">{b.type.paid ? ` / ${b.quota} left` : " days taken"}</span></p>
                {b.type.paid && <Progress className="mt-2" value={(b.used / Math.max(1, b.quota)) * 100} />}
                {b.type.paid && (b.carriedForward > 0 || (b.type.accrual && b.type.accrual !== "upfront")) && (
                  <p className="mt-1 text-xs text-muted-foreground">{b.accrued} accrued{b.carriedForward > 0 && ` + ${b.carriedForward} carried forward`}</p>
                )}
                {b.pending > 0 && <p className="mt-1 text-xs text-warning">{b.pending} pending</p>}
              </Card>
            ))}
          </div>
          <Section title="My requests">
            {mine.length === 0 ? <EmptyState title="No leave requests yet" /> : (
              <Paginated items={mine} label="requests">{(pageItems) => (
                <Table head={["Type", "Dates", "Days", "Reason", "Status", ""]}>
                  {pageItems.map((r) => {
                    const ty = typeName(r.leaveTypeId);
                    return (
                      <tr key={r.id}>
                        <Td><span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: ty?.color }} />{ty?.name}</span></Td>
                        <Td className="whitespace-nowrap">{formatDate(r.from, "d MMM")}{r.to !== r.from && ` – ${formatDate(r.to, "d MMM")}`}{r.halfDay && " (½)"}</Td>
                        <Td>{r.days}</Td>
                        <Td className="max-w-48 truncate text-muted-foreground">{r.reason}</Td>
                        <Td><StatusBadge status={r.status} label={stepLabel(r.status, r.approval)} /></Td>
                        <Td>{(r.status === "pending" || (r.status === "approved" && r.from > t)) && <Button size="sm" variant="ghost" onClick={() => run(() => api.leave.cancel(r.id), "Leave cancelled")}>Cancel</Button>}</Td>
                      </tr>
                    );
                  })}
                </Table>
              )}</Paginated>
            )}
          </Section>
        </div>
      )}

      {tab === "approvals" && (
        <div className="space-y-5">
          <Section title="Team requests" actions={<ExportButton dataset="leave" params={{ year: t.slice(0, 4) }} label={`Export ${t.slice(0, 4)}`} />}>
            {team.length === 0 ? <EmptyState title="No requests from your team" /> : (
              <Paginated items={team} label="requests">{(pageItems) => (
                <ul className="divide-y">
                  {pageItems.map((r) => {
                    const ty = typeName(r.leaveTypeId);
                    return (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <div className="text-sm">
                          <p className="font-medium">{people.name(r.userId)} <span className="font-normal text-muted-foreground">· {ty?.name} · {r.days} day(s)</span></p>
                          <p className="text-muted-foreground">{formatDate(r.from)}{r.to !== r.from && ` – ${formatDate(r.to)}`} · {r.reason}</p>
                        </div>
                        {r.awaitingMe ? (
                          <div className="flex items-center gap-2">
                            {stepLabel(r.status, r.approval) && <Badge tone="amber">{stepLabel(r.status, r.approval)}</Badge>}
                            <ApproveButtons onApprove={() => run(() => api.leave.review(r.id, true), "Approved")} onReject={() => run(() => api.leave.review(r.id, false), "Leave rejected")} />
                          </div>
                        ) : <div className="flex items-center gap-2"><StatusBadge status={r.status} label={stepLabel(r.status, r.approval)} />{isHr && r.status === "approved" && <Button size="sm" variant="ghost" onClick={() => run(() => api.leave.cancel(r.id), "Cancelled")}>Cancel</Button>}</div>}
                      </li>
                    );
                  })}
                </ul>
              )}</Paginated>
            )}
          </Section>
          {data.compOffs.some((c) => c.userId !== user.id) && (
            <Section title="Comp-off claims">
              <Paginated items={data.compOffs.filter((c) => c.userId !== user.id)} label="claims">{(pageItems) => (
                <ul className="divide-y">
                  {pageItems.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div><p className="font-medium">{people.name(c.userId)} <span className="font-normal text-muted-foreground">· worked {formatDate(c.workedOn, "EEE d MMM")} · {c.days} day</span></p><p className="text-muted-foreground">{c.reason}</p></div>
                      {c.awaitingMe ? <ApproveButtons onApprove={() => run(() => api.leave.reviewCompOff(c.id, true), "Comp-off approved")} onReject={() => run(() => api.leave.reviewCompOff(c.id, false), "Comp-off rejected")} /> : <StatusBadge status={c.status} label={stepLabel(c.status, c.approval)} />}
                    </li>
                  ))}
                </ul>
              )}</Paginated>
            </Section>
          )}
        </div>
      )}

      {tab === "compoff" && (
        <Section title="My comp-off claims" actions={<Button size="sm" onClick={() => { comp.reset({ workedOn: shiftDays(t, -1), halfDay: false, reason: "" }); setClaiming(true); }}><Plus /> Claim</Button>}>
          <p className="px-4 pt-3 text-xs text-muted-foreground">Worked on a weekly off or holiday? Claim it within 30 days. Approved credit appears as Comp Off leave and must be used within 90 days.</p>
          {myComp.length === 0 ? <EmptyState title="No comp-off claims" /> : (
            <Paginated items={myComp} label="claims">{(pageItems) => (
              <Table head={["Worked on", "Credit", "Reason", "Use by", "Status"]}>
                {pageItems.map((c) => <tr key={c.id}><Td>{formatDate(c.workedOn, "EEE d MMM yyyy")}</Td><Td>{c.days} day</Td><Td className="max-w-56 truncate text-muted-foreground">{c.reason}</Td><Td>{c.status === "approved" ? formatDate(c.expiresOn) : "—"}</Td><Td><StatusBadge status={c.status} label={stepLabel(c.status, c.approval)} /></Td></tr>)}
              </Table>
            )}</Paginated>
          )}
        </Section>
      )}

      {tab === "calendar" && <TeamCalendar month={calMonth} onMonth={setCalMonth} entries={calendar ?? []} name={people.name} typeColor={(id) => typeName(id)?.color ?? "#64748b"} typeName={(id) => typeName(id)?.name ?? ""} holidays={data.holidays} />}

      {tab === "holidays" && (
        <Section title={`Holidays ${t.slice(0, 4)}`} actions={isHr && <Button size="sm" onClick={() => setHoliday({ name: "", date: t, optional: false, locationId: "" })}><Plus /> Add holiday</Button>}>
          <Paginated items={data.holidays} label="holidays">{(pageItems) => (
            <ul className="divide-y">
              {data.holidays.length === 0 && <li className="p-4 text-sm text-muted-foreground">No holidays configured</li>}
              {pageItems.map((h) => (
                <li key={h.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${h.date < t ? "opacity-50" : ""}`}>
                  <span className="w-24 shrink-0 font-medium">{formatDate(h.date, "EEE, d MMM")}</span>
                  <span className="flex-1">{h.name}</span>
                  {h.locationId && <Badge tone="blue">{locName(h.locationId) ?? "Location"}</Badge>}
                  {h.optional && <Badge>Optional</Badge>}
                  {isHr && <ConfirmButton variant="ghost" size="icon" aria-label="Remove" title={`Remove ${h.name}?`} confirmLabel="Remove" onConfirm={() => run(() => api.leave.removeHoliday(h.id), "Removed")}><Trash2 /></ConfirmButton>}
                </li>
              ))}
            </ul>
          )}</Paginated>
        </Section>
      )}

      {tab === "policies" && (
        <Section title="Leave types" actions={<div className="flex gap-2"><ExportButton dataset="leave_balances" params={{ year: t.slice(0, 4) }} label="Export balances" /><Button size="sm" onClick={() => setTypeEdit({ v: { ...NEW_TYPE } })}><Plus /> Add type</Button></div>}>
          <Paginated items={data.types} label="leave types">{(pageItems) => (
            <Table head={["Type", "Code", "Quota", "Accrual", "Paid", "Carry forward", "Rules", ""]}>
              {pageItems.map((ty) => (
                <tr key={ty.id}>
                  <Td><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: ty.color }} />{ty.name}{ty.isCompOff && <Badge>System</Badge>}</span></Td>
                  <Td>{ty.code}</Td>
                  <Td>{ty.isCompOff ? "Earned" : `${ty.annualQuota}/yr`}</Td>
                  <Td className="capitalize">{ty.isCompOff ? "On approval" : ty.accrual ?? "upfront"}{ty.prorate && !ty.isCompOff && <span className="text-xs text-muted-foreground"> · pro-rata</span>}</Td>
                  <Td>{ty.paid ? "Yes" : "No (loss of pay)"}</Td>
                  <Td>{ty.carryForward ? `Yes${ty.carryForwardLimit ? ` (max ${ty.carryForwardLimit})` : ""}` : "No"}</Td>
                  <Td className="text-xs text-muted-foreground">{[ty.maxDaysPerRequest && `≤${ty.maxDaysPerRequest} days/request`, ty.minNoticeDays && `${ty.minNoticeDays} days notice`, ty.encashable && "Encashable"].filter(Boolean).join(" · ") || "—"}</Td>
                  <Td><div className="flex justify-end gap-1">
                    <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setTypeEdit({ id: ty.id, system: ty.isCompOff, v: { name: ty.name, code: ty.code, annualQuota: ty.annualQuota, paid: ty.paid, carryForward: ty.carryForward, color: ty.color, accrual: ty.accrual ?? "upfront", prorate: !!ty.prorate, carryForwardLimit: ty.carryForwardLimit, maxDaysPerRequest: ty.maxDaysPerRequest, minNoticeDays: ty.minNoticeDays, encashable: !!ty.encashable } })}><Pencil /></Button>
                    {!ty.isCompOff && <ConfirmButton variant="ghost" size="icon" aria-label="Remove" title={`Remove ${ty.name}?`} description="Types with history are archived." confirmLabel="Remove" onConfirm={() => run(() => api.leave.removeType(ty.id), "Removed")}><Trash2 /></ConfirmButton>}
                  </div></Td>
                </tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
      )}

      <Dialog open={applying} onClose={() => setApplying(false)} title="Apply for leave"
        footer={<><Button variant="outline" onClick={() => setApplying(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.leave.apply(apply.values), "Leave requested")) setApplying(false); }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Leave type" className="sm:col-span-2">
            <Select {...apply.bind("leaveTypeId")}>{applicable.map((b) => <option key={b.type.id} value={b.type.id}>{b.type.name}{b.type.paid ? ` (${b.available} left)` : ""}</option>)}</Select>
          </Field>
          <Field label="From"><Input type="date" {...apply.bind("from")} /></Field>
          <Field label="To"><Input type="date" min={apply.values.from} {...apply.bind("to")} /></Field>
          <div className="sm:col-span-2"><Checkbox checked={apply.values.halfDay} onChange={(v) => apply.set("halfDay", v)} label="Half day" /></div>
          <Field label="Reason" className="sm:col-span-2"><Textarea {...apply.bind("reason")} /></Field>
          <p className="text-sm text-muted-foreground sm:col-span-2">Working days requested: <b className="text-foreground">{days}</b> (weekly offs and holidays excluded)</p>
        </div>
      </Dialog>

      <Dialog open={claiming} onClose={() => setClaiming(false)} title="Claim comp-off" description="For a weekly off or holiday you worked on."
        footer={<><Button variant="outline" onClick={() => setClaiming(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.leave.requestCompOff(comp.values), "Comp-off requested")) { setClaiming(false); setTab("compoff"); } }}>Submit</Button></>}>
        <div className="grid gap-4">
          <Field label="Day worked"><Input type="date" max={t} min={shiftDays(t, -30)} {...comp.bind("workedOn")} /></Field>
          <Checkbox checked={comp.values.halfDay} onChange={(v) => comp.set("halfDay", v)} label="Half day only" />
          <Field label="What did you work on?"><Textarea {...comp.bind("reason")} /></Field>
        </div>
      </Dialog>

      <Dialog open={!!typeEdit} onClose={() => setTypeEdit(undefined)} wide title={typeEdit?.id ? "Edit leave type" : "New leave type"}
        footer={<><Button variant="outline" onClick={() => setTypeEdit(undefined)}>Cancel</Button><Button onClick={async () => { if (typeEdit && (await run(() => api.leave.saveType(typeEdit.v, typeEdit.id), "Saved"))) setTypeEdit(undefined); }}>Save</Button></>}>
        {typeEdit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={typeEdit.v.name} onChange={(e) => setType({ name: e.target.value })} /></Field>
            <Field label="Colour"><Input type="color" value={typeEdit.v.color} onChange={(e) => setType({ color: e.target.value })} /></Field>
            {!typeEdit.system && <>
              <Field label="Code"><Input value={typeEdit.v.code} onChange={(e) => setType({ code: e.target.value })} /></Field>
              <Field label="Days per year"><Input type="number" min={0} value={typeEdit.v.annualQuota} onChange={(e) => setType({ annualQuota: Number(e.target.value) })} /></Field>
              <Field label="Accrual" hint="Monthly credits quota/12 each month">
                <Select value={typeEdit.v.accrual ?? "upfront"} onChange={(e) => setType({ accrual: e.target.value as TypeForm["accrual"] })}>
                  <option value="upfront">All on 1 January</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option>
                </Select>
              </Field>
              <Field label="Carry-forward limit (days)" hint="Blank = no limit"><Input type="number" min={0} disabled={!typeEdit.v.carryForward} value={typeEdit.v.carryForwardLimit ?? ""} onChange={(e) => setType({ carryForwardLimit: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>
              <Field label="Max days per request" hint="Blank = no limit"><Input type="number" min={0} value={typeEdit.v.maxDaysPerRequest ?? ""} onChange={(e) => setType({ maxDaysPerRequest: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>
              <Field label="Apply at least (days ahead)" hint="Blank = any time"><Input type="number" min={0} value={typeEdit.v.minNoticeDays ?? ""} onChange={(e) => setType({ minNoticeDays: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>
              <Checkbox checked={typeEdit.v.paid} onChange={(v) => setType({ paid: v })} label="Paid leave" />
              <Checkbox checked={!!typeEdit.v.prorate} onChange={(v) => setType({ prorate: v })} label="Pro-rata for mid-year joiners" />
              <Checkbox checked={typeEdit.v.carryForward} onChange={(v) => setType({ carryForward: v })} label="Carry forward unused days" />
              <Checkbox checked={!!typeEdit.v.encashable} onChange={(v) => setType({ encashable: v })} label="Encash unused days on exit" />
            </>}
          </div>
        )}
      </Dialog>

      <Dialog open={!!holiday} onClose={() => setHoliday(undefined)} title="Add holiday"
        footer={<><Button variant="outline" onClick={() => setHoliday(undefined)}>Cancel</Button><Button onClick={async () => { if (holiday && (await run(() => api.leave.saveHoliday(holiday), "Holiday added"))) setHoliday(undefined); }}>Save</Button></>}>
        {holiday && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={holiday.name} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} /></Field>
            <Field label="Date"><Input type="date" value={holiday.date} onChange={(e) => setHoliday({ ...holiday, date: e.target.value })} /></Field>
            {data.locations.length > 1 && (
              <Field label="Applies to" className="sm:col-span-2">
                <Select value={holiday.locationId} onChange={(e) => setHoliday({ ...holiday, locationId: e.target.value })}>
                  <option value="">Every location</option>{data.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </Select>
              </Field>
            )}
            <Checkbox checked={holiday.optional} onChange={(v) => setHoliday({ ...holiday, optional: v })} label="Optional (restricted) holiday" />
          </div>
        )}
      </Dialog>
    </>
  );
}

function TeamCalendar({
  month, onMonth, entries, name, typeColor, typeName, holidays,
}: {
  month: string;
  onMonth: (m: string) => void;
  entries: { userId: string; from: string; to: string; status: string; leaveTypeId: string; halfDay: boolean }[];
  name: (id: string) => string;
  typeColor: (id: string) => string;
  typeName: (id: string) => string;
  holidays: { date: string; name: string; optional: boolean }[];
}) {
  const days = daysInMonth(month);
  const users = [...new Set(entries.map((e) => e.userId))].sort((a, b) => name(a).localeCompare(name(b)));
  const shift = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m - 1 + n, 1);
    onMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const holiday = (d: string) => holidays.find((h) => h.date === d && !h.optional);
  return (
    <Section title="Who is away" actions={<div className="flex items-center gap-1"><Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft /></Button><span className="w-32 text-center text-sm font-medium">{formatMonth(month)}</span><Button variant="ghost" size="icon" aria-label="Next month" onClick={() => shift(1)}><ChevronRight /></Button></div>}>
      {users.length === 0 ? <EmptyState title="No one is away this month" /> : (
        <div className="overflow-x-auto p-3">
          <table className="border-separate border-spacing-0.5 text-[11px]">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 min-w-36 bg-card pr-2 text-left font-medium text-muted-foreground">Employee</th>
                {days.map((d) => <th key={d} title={holiday(d)?.name} className={cn("w-6 text-center font-medium", (weekday(d) === 0 || weekday(d) === 6) && "text-muted-foreground/60", holiday(d) && "text-pink-500")}>{Number(d.slice(8))}</th>)}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u}>
                  <td className="sticky left-0 z-10 truncate bg-card pr-2 text-xs">{name(u)}</td>
                  {days.map((d) => {
                    const e = entries.find((x) => x.userId === u && x.from <= d && x.to >= d);
                    return (
                      <td key={d} title={e ? `${typeName(e.leaveTypeId)}${e.status === "pending" ? " (pending)" : ""}` : undefined}
                        className={cn("h-6 w-6 rounded", !e && (weekday(d) === 0 || weekday(d) === 6 ? "bg-muted/60" : "bg-muted/25"))}
                        style={e ? { background: typeColor(e.leaveTypeId), opacity: e.status === "pending" ? 0.45 : 1 } : undefined} />
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted-foreground">Faded cells are pending requests. You see your team and approved leave in your department.</p>
        </div>
      )}
    </Section>
  );
}
