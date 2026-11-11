"use client";

import * as React from "react";
import { LogIn, LogOut, Plus } from "lucide-react";
import { EmptyState, PageHeader, Section, StatCard, useForm } from "@/components/shared";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar, Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { MonthPicker } from "@/components/workspace/month-picker";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { AttendanceStatus } from "@/core/domain/types";
import { daysInMonth, formatDate, shiftDays, today, weekday } from "@/core/infrastructure/dates";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

const CELL: Record<string, string> = {
  present: "bg-emerald-500/80 text-white", late: "bg-amber-500/80 text-white", half_day: "bg-amber-300 text-black",
  wfh: "bg-sky-500/80 text-white", absent: "bg-red-500/80 text-white", leave: "bg-violet-500/80 text-white",
  holiday: "bg-pink-400/70 text-white", off: "bg-muted text-muted-foreground", future: "bg-card text-muted-foreground border",
};

export default function AttendancePage() {
  const { user, company, canAccess } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<"me" | "team" | "requests">("me");
  const [month, setMonth] = React.useState(today().slice(0, 7));
  const [date, setDate] = React.useState(shiftDays(today(), -1));
  const [regOpen, setRegOpen] = React.useState(false);
  const form = useForm({ date: shiftDays(today(), -1), clockIn: "09:30", clockOut: "18:30", reason: "" });
  const isHr = user?.role === "hr_admin";
  const hasLeave = canAccess("leave");

  const { data } = useLiveQuery(async () => {
    const isApprover = await api.employees.isManagerOfAnyone();
    const [requests, holidays, record, mine, regs, team, register] = await Promise.all([
      hasLeave ? api.leave.requests() : [],
      hasLeave ? api.leave.holidays(month.slice(0, 4)) : [],
      api.attendance.todayRecord(),
      api.attendance.month(month, user!.id),
      api.attendance.regularizations(),
      isApprover ? api.employees.team() : [],
      isApprover ? api.attendance.forDate(date) : [],
    ]);
    const leaves = requests.filter((r) => r.userId === user!.id && r.status === "approved");
    return { isApprover, record, mine, leaves, holidays, regs, team, register };
  }, [month, date, user?.id, hasLeave]);
  if (!data || !company || !user) return null;
  const isApprover = data.isApprover;

  const t = today();
  const statusFor = (d: string) => {
    const rec = data.mine.find((r) => r.date === d);
    if (rec) return rec.status;
    if (data.leaves.some((l) => l.from <= d && l.to >= d)) return "leave";
    if (data.holidays.some((h) => h.date === d && !h.optional)) return "holiday";
    if (!company.settings.workWeek.includes(weekday(d))) return "off";
    if (d >= t) return "future";
    return "absent";
  };
  const days = daysInMonth(month);
  const counts = days.reduce<Record<string, number>>((acc, d) => { const s = statusFor(d); acc[s] = (acc[s] ?? 0) + 1; return acc; }, {});
  const hours = data.mine.reduce((s, r) => s + r.workMinutes, 0) / 60;
  const pendingForMe = data.regs.filter((r) => r.status === "pending" && r.userId !== user.id);
  const myRegs = data.regs.filter((r) => r.userId === user.id);

  const tabs = [
    { id: "me" as const, label: "My attendance" },
    ...(isApprover ? [{ id: "team" as const, label: "Team register" }, { id: "requests" as const, label: "Regularizations", count: pendingForMe.length }] : []),
  ];

  return (
    <>
      <PageHeader title="Attendance" description={`Shift ${company.settings.shiftStart}–${company.settings.shiftEnd}, ${company.settings.graceMinutes} min grace`}
        actions={<>
          {!data.record && <Button onClick={() => run(() => api.attendance.clockIn(), "Clocked in")}><LogIn /> Clock in</Button>}
          {data.record && !data.record.clockOut && <Button variant="outline" onClick={() => run(() => api.attendance.clockOut(), "Clocked out")}><LogOut /> Clock out ({data.record.clockIn})</Button>}
          <Button variant="outline" onClick={() => setRegOpen(true)}><Plus /> Regularize</Button>
        </>} />
      {tabs.length > 1 && <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>}

      {tab === "me" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Present" value={(counts.present ?? 0) + (counts.wfh ?? 0)} hint={`${counts.wfh ?? 0} WFH`} />
            <StatCard label="Late / half day" value={(counts.late ?? 0) + (counts.half_day ?? 0)} />
            <StatCard label="Absent" value={counts.absent ?? 0} hint={`${counts.leave ?? 0} on leave`} />
            <StatCard label="Hours logged" value={hours.toFixed(1)} />
          </div>
          <Card className="p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <MonthPicker value={month} onChange={setMonth} max={t.slice(0, 7)} />
              <div className="flex flex-wrap gap-2 text-xs">
                {["present", "late", "half_day", "wfh", "leave", "holiday", "absent"].map((s) => <span key={s} className="flex items-center gap-1"><span className={cn("size-3 rounded", CELL[s])} />{s.replace("_", " ")}</span>)}
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="py-1 font-medium text-muted-foreground">{d}</div>)}
              {Array.from({ length: weekday(days[0]) }).map((_, i) => <div key={`e${i}`} />)}
              {days.map((d) => {
                const s = statusFor(d);
                const rec = data.mine.find((r) => r.date === d);
                return (
                  <div key={d} title={rec ? `${rec.clockIn ?? ""}–${rec.clockOut ?? ""}` : s} className={cn("flex aspect-square flex-col items-center justify-center rounded-lg sm:aspect-[4/3]", CELL[s], d === t && "ring-2 ring-primary")}>
                    <span className="font-semibold">{Number(d.slice(8))}</span>
                    {rec?.clockIn && <span className="hidden text-[10px] sm:block">{rec.clockIn}</span>}
                  </div>
                );
              })}
            </div>
          </Card>
          <Section title="My regularization requests">
            {myRegs.length === 0 ? <EmptyState title="No requests" description="Forgot to clock in or out? Raise a regularization." /> : (
              <ul className="divide-y">{myRegs.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"><span>{formatDate(r.date)} · {r.clockIn}–{r.clockOut} <span className="text-muted-foreground">— {r.reason}</span></span><StatusBadge status={r.status} /></li>)}</ul>
            )}
          </Section>
        </div>
      )}

      {tab === "team" && (
        <Section title="Daily register" actions={<Input type="date" className="w-auto" max={t} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" />}>
          <Table head={["Employee", "In", "Out", "Hours", "Status", ...(isHr ? ["Mark"] : [])]}>
            {data.team.map((p) => {
              const rec = data.register.find((r) => r.userId === p.id);
              return (
                <tr key={p.id}>
                  <Td><span className="flex items-center gap-2"><Avatar name={p.name} className="size-7" />{p.name}</span></Td>
                  <Td>{rec?.clockIn ?? "—"}</Td><Td>{rec?.clockOut ?? "—"}</Td>
                  <Td>{rec ? (rec.workMinutes / 60).toFixed(1) : "—"}</Td>
                  <Td><StatusBadge status={rec?.status ?? "absent"} /></Td>
                  {isHr && (
                    <Td>
                      <Select className="h-8 w-32 text-xs" value={rec?.status ?? ""} aria-label={`Mark ${p.name}`} onChange={(e) => run(() => api.attendance.adminMark(p.id, date, e.target.value as AttendanceStatus), "Attendance updated")}>
                        <option value="" disabled>—</option>
                        {["present", "late", "half_day", "wfh", "absent"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                      </Select>
                    </Td>
                  )}
                </tr>
              );
            })}
          </Table>
        </Section>
      )}

      {tab === "requests" && (
        <Section title="Regularization requests">
          {data.regs.filter((r) => r.userId !== user.id).length === 0 ? <EmptyState title="No requests from your team" /> : (
            <ul className="divide-y">
              {data.regs.filter((r) => r.userId !== user.id).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="text-sm">
                    <p className="font-medium">{people.name(r.userId)} · {formatDate(r.date)}</p>
                    <p className="text-muted-foreground">{r.clockIn}–{r.clockOut} · {r.reason}</p>
                  </div>
                  {r.status === "pending" ? (
                    <ApproveButtons onApprove={() => run(() => api.attendance.reviewRegularization(r.id, true), "Approved")} onReject={() => run(() => api.attendance.reviewRegularization(r.id, false), "Rejected")} />
                  ) : <StatusBadge status={r.status} />}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <Dialog open={regOpen} onClose={() => setRegOpen(false)} title="Regularize attendance" description="Correct a missed or wrong clock-in. Your manager approves it."
        footer={<><Button variant="outline" onClick={() => setRegOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.attendance.requestRegularization(form.values), "Request sent")) { setRegOpen(false); form.reset(); } }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Date"><Input type="date" max={t} {...form.bind("date")} /></Field>
          <Field label="Clock in"><Input type="time" {...form.bind("clockIn")} /></Field>
          <Field label="Clock out"><Input type="time" {...form.bind("clockOut")} /></Field>
          <Field label="Reason" className="sm:col-span-3"><Textarea {...form.bind("reason")} /></Field>
        </div>
      </Dialog>
    </>
  );
}
