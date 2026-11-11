"use client";

import * as React from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, useForm } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Progress, Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { LeaveType } from "@/core/domain/types";
import { formatDate, today } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

type Tab = "mine" | "approvals" | "holidays" | "policies";

export default function LeavePage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<Tab>("mine");
  const [applying, setApplying] = React.useState(false);
  const [typeEdit, setTypeEdit] = React.useState<{ id?: string; v: Omit<LeaveType, "id" | "createdAt" | "updatedAt" | "companyId"> }>();
  const [holiday, setHoliday] = React.useState<{ name: string; date: string; optional: boolean }>();
  const t = today();
  const apply = useForm({ leaveTypeId: "", from: t, to: t, halfDay: false, reason: "" });
  const isHr = user?.role === "hr_admin";
  const { from, to, halfDay } = apply.values;
  const validRange = !!from && !!to && to >= from;

  const { data } = useLiveQuery(async () => {
    const [balances, types, allTypes, requests, holidays, isApprover] = await Promise.all([
      api.leave.balances(),
      api.leave.types(),
      api.leave.types(true),
      api.leave.requests(),
      api.leave.holidays(),
      api.employees.isManagerOfAnyone(),
    ]);
    return { balances, types, allTypes, requests, holidays, isApprover };
  }, [user?.id]);
  const { data: requestedDays } = useLiveQuery(
    async () => (validRange && applying ? api.leave.countDays(from, to, halfDay) : 0),
    [from, to, halfDay, validRange, applying],
  );
  if (!data || !user) return null;
  const isApprover = data.isApprover;
  const typeName = (id: string) => data.allTypes.find((x) => x.id === id);
  const mine = data.requests.filter((r) => r.userId === user.id);
  const team = data.requests.filter((r) => r.userId !== user.id);
  const pending = team.filter((r) => r.status === "pending");
  const days = requestedDays ?? 0;

  const tabs = [
    { id: "mine" as const, label: "My leave" },
    ...(isApprover ? [{ id: "approvals" as const, label: "Approvals", count: pending.length }] : []),
    { id: "holidays" as const, label: "Holidays" },
    ...(isHr ? [{ id: "policies" as const, label: "Leave types" }] : []),
  ];

  return (
    <>
      <PageHeader title="Leave" actions={<Button onClick={() => { apply.reset({ leaveTypeId: data.types[0]?.id ?? "", from: t, to: t, halfDay: false, reason: "" }); setApplying(true); }}><Plus /> Apply leave</Button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>

      {tab === "mine" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {data.balances.map((b) => (
              <Card key={b.type.id} className="p-4">
                <p className="text-xs text-muted-foreground">{b.type.name}</p>
                <p className="mt-1 text-2xl font-semibold">{b.type.paid ? b.available : b.used}<span className="text-sm font-normal text-muted-foreground">{b.type.paid ? ` / ${b.quota} left` : " days taken"}</span></p>
                {b.type.paid && <Progress className="mt-2" value={(b.used / Math.max(1, b.quota)) * 100} />}
                {b.pending > 0 && <p className="mt-1 text-xs text-warning">{b.pending} pending</p>}
              </Card>
            ))}
          </div>
          <Section title="My requests">
            {mine.length === 0 ? <EmptyState title="No leave requests yet" /> : (
              <Table head={["Type", "Dates", "Days", "Reason", "Status", ""]}>
                {mine.map((r) => {
                  const ty = typeName(r.leaveTypeId);
                  return (
                    <tr key={r.id}>
                      <Td><span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: ty?.color }} />{ty?.name}</span></Td>
                      <Td className="whitespace-nowrap">{formatDate(r.from, "d MMM")}{r.to !== r.from && ` – ${formatDate(r.to, "d MMM")}`}{r.halfDay && " (½)"}</Td>
                      <Td>{r.days}</Td>
                      <Td className="max-w-48 truncate text-muted-foreground">{r.reason}</Td>
                      <Td><StatusBadge status={r.status} /></Td>
                      <Td>{(r.status === "pending" || (r.status === "approved" && r.from > t)) && <Button size="sm" variant="ghost" onClick={() => run(() => api.leave.cancel(r.id), "Leave cancelled")}>Cancel</Button>}</Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Section>
        </div>
      )}

      {tab === "approvals" && (
        <Section title="Team requests">
          {team.length === 0 ? <EmptyState title="No requests from your team" /> : (
            <ul className="divide-y">
              {team.map((r) => {
                const ty = typeName(r.leaveTypeId);
                return (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="text-sm">
                      <p className="font-medium">{people.name(r.userId)} <span className="font-normal text-muted-foreground">· {ty?.name} · {r.days} day(s)</span></p>
                      <p className="text-muted-foreground">{formatDate(r.from)}{r.to !== r.from && ` – ${formatDate(r.to)}`} · {r.reason}</p>
                    </div>
                    {r.status === "pending" ? (
                      <ApproveButtons onApprove={() => run(() => api.leave.review(r.id, true), "Leave approved")} onReject={() => run(() => api.leave.review(r.id, false), "Leave rejected")} />
                    ) : <div className="flex items-center gap-2"><StatusBadge status={r.status} />{isHr && r.status === "approved" && <Button size="sm" variant="ghost" onClick={() => run(() => api.leave.cancel(r.id), "Cancelled")}>Cancel</Button>}</div>}
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      )}

      {tab === "holidays" && (
        <Section title={`Holidays ${t.slice(0, 4)}`} actions={isHr && <Button size="sm" onClick={() => setHoliday({ name: "", date: t, optional: false })}><Plus /> Add holiday</Button>}>
          <ul className="divide-y">
            {data.holidays.length === 0 && <li className="p-4 text-sm text-muted-foreground">No holidays configured</li>}
            {data.holidays.map((h) => (
              <li key={h.id} className={`flex items-center gap-3 px-4 py-2.5 text-sm ${h.date < t ? "opacity-50" : ""}`}>
                <span className="w-24 shrink-0 font-medium">{formatDate(h.date, "EEE, d MMM")}</span>
                <span className="flex-1">{h.name}</span>
                {h.optional && <Badge>Optional</Badge>}
                {isHr && <ConfirmButton variant="ghost" size="icon" aria-label="Remove" title={`Remove ${h.name}?`} confirmLabel="Remove" onConfirm={() => run(() => api.leave.removeHoliday(h.id), "Removed")}><Trash2 /></ConfirmButton>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {tab === "policies" && (
        <Section title="Leave types" actions={<Button size="sm" onClick={() => setTypeEdit({ v: { name: "", code: "", annualQuota: 12, paid: true, carryForward: false, color: "#6366f1" } })}><Plus /> Add type</Button>}>
          <Table head={["Type", "Code", "Annual quota", "Paid", "Carry forward", ""]}>
            {data.types.map((ty) => (
              <tr key={ty.id}>
                <Td><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: ty.color }} />{ty.name}</span></Td>
                <Td>{ty.code}</Td><Td>{ty.annualQuota}</Td><Td>{ty.paid ? "Yes" : "No (loss of pay)"}</Td><Td>{ty.carryForward ? "Yes" : "No"}</Td>
                <Td><div className="flex justify-end gap-1">
                  <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setTypeEdit({ id: ty.id, v: { name: ty.name, code: ty.code, annualQuota: ty.annualQuota, paid: ty.paid, carryForward: ty.carryForward, color: ty.color } })}><Pencil /></Button>
                  <ConfirmButton variant="ghost" size="icon" aria-label="Remove" title={`Remove ${ty.name}?`} description="Types with history are archived." confirmLabel="Remove" onConfirm={() => run(() => api.leave.removeType(ty.id), "Removed")}><Trash2 /></ConfirmButton>
                </div></Td>
              </tr>
            ))}
          </Table>
        </Section>
      )}

      <Dialog open={applying} onClose={() => setApplying(false)} title="Apply for leave"
        footer={<><Button variant="outline" onClick={() => setApplying(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.leave.apply(apply.values), "Leave requested")) setApplying(false); }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Leave type" className="sm:col-span-2">
            <Select {...apply.bind("leaveTypeId")}>{data.balances.map((b) => <option key={b.type.id} value={b.type.id}>{b.type.name}{b.type.paid ? ` (${b.available} left)` : ""}</option>)}</Select>
          </Field>
          <Field label="From"><Input type="date" {...apply.bind("from")} /></Field>
          <Field label="To"><Input type="date" min={apply.values.from} {...apply.bind("to")} /></Field>
          <div className="sm:col-span-2"><Checkbox checked={apply.values.halfDay} onChange={(v) => apply.set("halfDay", v)} label="Half day" /></div>
          <Field label="Reason" className="sm:col-span-2"><Textarea {...apply.bind("reason")} /></Field>
          <p className="text-sm text-muted-foreground sm:col-span-2">Working days requested: <b className="text-foreground">{days}</b> (weekly offs and holidays excluded)</p>
        </div>
      </Dialog>

      <Dialog open={!!typeEdit} onClose={() => setTypeEdit(undefined)} title={typeEdit?.id ? "Edit leave type" : "New leave type"}
        footer={<><Button variant="outline" onClick={() => setTypeEdit(undefined)}>Cancel</Button><Button onClick={async () => { if (typeEdit && await run(() => api.leave.saveType(typeEdit.v, typeEdit.id), "Saved")) setTypeEdit(undefined); }}>Save</Button></>}>
        {typeEdit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={typeEdit.v.name} onChange={(e) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, name: e.target.value } })} /></Field>
            <Field label="Code"><Input value={typeEdit.v.code} onChange={(e) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, code: e.target.value } })} /></Field>
            <Field label="Days per year"><Input type="number" min={0} value={typeEdit.v.annualQuota} onChange={(e) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, annualQuota: Number(e.target.value) } })} /></Field>
            <Field label="Colour"><Input type="color" value={typeEdit.v.color} onChange={(e) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, color: e.target.value } })} /></Field>
            <Checkbox checked={typeEdit.v.paid} onChange={(v) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, paid: v } })} label="Paid leave" />
            <Checkbox checked={typeEdit.v.carryForward} onChange={(v) => setTypeEdit({ ...typeEdit, v: { ...typeEdit.v, carryForward: v } })} label="Carry forward unused days" />
          </div>
        )}
      </Dialog>

      <Dialog open={!!holiday} onClose={() => setHoliday(undefined)} title="Add holiday"
        footer={<><Button variant="outline" onClick={() => setHoliday(undefined)}>Cancel</Button><Button onClick={async () => { if (holiday && await run(() => api.leave.saveHoliday(holiday), "Holiday added")) setHoliday(undefined); }}>Save</Button></>}>
        {holiday && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={holiday.name} onChange={(e) => setHoliday({ ...holiday, name: e.target.value })} /></Field>
            <Field label="Date"><Input type="date" value={holiday.date} onChange={(e) => setHoliday({ ...holiday, date: e.target.value })} /></Field>
            <Checkbox checked={holiday.optional} onChange={(v) => setHoliday({ ...holiday, optional: v })} label="Optional (restricted) holiday" />
          </div>
        )}
      </Dialog>
    </>
  );
}
