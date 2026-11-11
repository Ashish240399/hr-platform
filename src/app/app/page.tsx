"use client";

import Link from "next/link";
import { CalendarDays, CheckCircle2, Clock, Gift, LogIn, LogOut, Megaphone, PartyPopper, Users } from "lucide-react";
import { PageHeader, Section, StatCard } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import { formatDate, today } from "@/core/infrastructure/dates";
import { ROLE_LABELS } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function Home() {
  const { user, company, canAccess } = useApp();
  const isMobile = useIsMobile();
  const people = usePeople();
  const run = useAction();
  const t = today();
  const can = {
    attendance: canAccess("attendance"),
    leave: canAccess("leave"),
    expenses: canAccess("expenses"),
    timesheets: canAccess("timesheets"),
    announcements: canAccess("announcements"),
    onboarding: canAccess("onboarding"),
  };

  const { data } = useLiveQuery(async () => {
    const me = user!.id;
    const pending = <T extends { status: string; userId: string; awaitingMe?: boolean }>(xs: T[], status: string) =>
      xs.filter((r) => ("awaitingMe" in r ? r.awaitingMe : r.status === status && r.userId !== me)).length;
    // Everything starts at once; only the approver queues wait for the manager check.
    const approver = api.employees.isManagerOfAnyone();
    const ifApprover = <T,>(enabled: boolean, load: () => Promise<T[]>): Promise<T[]> =>
      enabled ? approver.then((yes) => (yes ? load() : [])) : Promise.resolve([]);
    const [record, leaveReqs, regs, claims, entries, onLeave, holidays, balances, announcements, tasks, compOffs, probations] = await Promise.all([
      can.attendance ? api.attendance.todayRecord() : undefined,
      ifApprover(can.leave, () => api.leave.requests()),
      ifApprover(can.attendance, () => api.attendance.regularizations()),
      ifApprover(can.expenses, () => api.expenses.claims()),
      ifApprover(can.timesheets, () => api.timesheets.entries()),
      can.leave ? api.leave.onLeave(t) : [],
      can.leave ? api.leave.holidays() : [],
      can.leave ? api.leave.balances() : [],
      can.announcements ? api.announcements.feed() : [],
      can.onboarding ? api.lifecycle.tasks() : [],
      ifApprover(can.leave, () => api.leave.compOffs()),
      user!.role === "hr_admin" ? api.employees.probationsDue(14) : [],
    ]);
    return {
      record,
      pendingLeave: pending(leaveReqs, "pending") + pending(compOffs, "pending"),
      probations,
      pendingReg: pending(regs, "pending"),
      pendingExp: pending(claims, "submitted"),
      pendingTime: pending(entries, "submitted"),
      onLeave,
      holidays: holidays.filter((h) => h.date >= t).slice(0, 3),
      balances: balances.filter((b) => b.type.paid),
      announcements: announcements.slice(0, 3),
      myTasks: tasks.filter((x) => !x.done && x.userId === me),
    };
  }, [user?.id, t, ...Object.values(can)]);

  if (!user || !company || !data) return <PageSkeleton variant="dashboard" />;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const thisMonth = t.slice(5, 7);
  const birthdays = people.active.filter((u) => u.dateOfBirth?.slice(5, 7) === thisMonth);
  const anniversaries = people.active.filter((u) => u.joiningDate?.slice(5, 7) === thisMonth && u.joiningDate.slice(0, 4) < t.slice(0, 4));
  // Timesheet approvals are web-only, so phones leave them out of the count.
  const pendingTime = isMobile ? 0 : data.pendingTime;
  const approvals = data.pendingLeave + data.pendingReg + data.pendingExp + pendingTime;

  return (
    <>
      <PageHeader title={`${greet}, ${user.name.split(" ")[0]}`} description={`${formatDate(t, "EEEE, d MMMM")} · ${ROLE_LABELS[user.role]} at ${company.name}`} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {canAccess("attendance") && (
          <Card className="p-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Today&apos;s attendance</p>
                <p className="mt-1 text-lg font-semibold">
                  {data.record?.clockOut ? `Done · ${data.record.clockIn}–${data.record.clockOut}` : data.record ? `Clocked in at ${data.record.clockIn}` : "Not clocked in"}
                </p>
                <p className="text-xs text-muted-foreground">Shift {company.settings.shiftStart}–{company.settings.shiftEnd}</p>
              </div>
              {!data.record && <Button onClick={() => run(() => api.attendance.clockIn(), "Clocked in")}><LogIn /> Clock in</Button>}
              {data.record && !data.record.clockOut && <Button variant="outline" onClick={() => run(() => api.attendance.clockOut(), "Clocked out")}><LogOut /> Clock out</Button>}
              {data.record?.clockOut && <StatusBadge status={data.record.status} />}
            </div>
          </Card>
        )}
        <StatCard label="Pending approvals" value={approvals} hint={approvals ? `${data.pendingLeave} leave · ${data.pendingReg} attendance · ${data.pendingExp} expenses${isMobile ? "" : ` · ${pendingTime} time`}` : "Nothing waiting on you"} icon={CheckCircle2} tone="#f59e0b" />
        <StatCard label="People" value={people.active.length} hint={`${data.onLeave.length} away today`} icon={Users} tone="#0ea5e9" />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {data.probations.length > 0 && (
            <Section title="Probations ending soon" actions={<span className="text-xs text-muted-foreground">Confirm or extend</span>}>
              <ul className="divide-y">
                {data.probations.map((u) => <li key={u.id}><Link href={`/app/employees/${u.id}`} className="flex justify-between gap-2 px-4 py-2.5 text-sm hover:bg-muted"><span>{u.name}</span><span className="text-xs text-muted-foreground">{formatDate(u.probationEndsAt)}</span></Link></li>)}
              </ul>
            </Section>
          )}
          {data.myTasks.length > 0 && (
            <Section title="Your checklist" actions={!isMobile && <Link href="/app/onboarding" className="text-sm text-primary">Open</Link>}>
              <ul className="divide-y">
                {data.myTasks.map((x) => <li key={x.id} className="flex justify-between gap-2 px-4 py-2.5 text-sm"><span>{x.title}</span><span className="text-xs text-muted-foreground">{formatDate(x.dueDate)}</span></li>)}
              </ul>
            </Section>
          )}
          {canAccess("leave") && data.balances.length > 0 && (
            <Section title="My leave balance" actions={<Link href="/app/leave" className="text-sm text-primary">Apply leave</Link>}>
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3">
                {data.balances.map((b) => (
                  <div key={b.type.id} className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">{b.type.name}</p>
                    <p className="text-xl font-semibold" style={{ color: b.type.color }}>{b.available}<span className="text-xs font-normal text-muted-foreground"> / {b.quota}</span></p>
                  </div>
                ))}
              </div>
            </Section>
          )}
          {canAccess("announcements") && (
            <Section title="Announcements" actions={<Link href="/app/announcements" className="text-sm text-primary">All</Link>}>
              <ul className="divide-y">
                {data.announcements.length === 0 && <li className="p-4 text-sm text-muted-foreground">No announcements</li>}
                {data.announcements.map((a) => (
                  <li key={a.id} className="px-4 py-3">
                    <p className="flex items-center gap-2 text-sm font-medium"><Megaphone className="size-4 text-primary" />{a.title}{a.pinned && <Badge tone="violet">Pinned</Badge>}</p>
                    <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{a.body}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <div className="space-y-5">
          {canAccess("leave") && (
            <Section title="Away today">
              <ul className="divide-y">
                {data.onLeave.length === 0 && <li className="p-4 text-sm text-muted-foreground">Everyone is in</li>}
                {data.onLeave.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar name={people.name(l.userId)} className="size-8" />
                    <div className="text-sm"><p className="font-medium">{people.name(l.userId)}</p><p className="text-xs text-muted-foreground">until {formatDate(l.to)}</p></div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="Celebrations this month">
            <ul className="divide-y">
              {birthdays.length + anniversaries.length === 0 && <li className="p-4 text-sm text-muted-foreground">None this month</li>}
              {birthdays.map((u) => <li key={`b${u.id}`} className="flex items-center gap-2 px-4 py-2.5 text-sm"><Gift className="size-4 text-pink-500" />{u.name}<span className="ml-auto text-xs text-muted-foreground">{formatDate(u.dateOfBirth, "d MMM")}</span></li>)}
              {anniversaries.map((u) => <li key={`a${u.id}`} className="flex items-center gap-2 px-4 py-2.5 text-sm"><PartyPopper className="size-4 text-amber-500" />{u.name}<span className="ml-auto text-xs text-muted-foreground">{Number(t.slice(0, 4)) - Number(u.joiningDate!.slice(0, 4))} yr</span></li>)}
            </ul>
          </Section>
          {canAccess("leave") && (
            <Section title="Upcoming holidays">
              <ul className="divide-y">
                {data.holidays.length === 0 && <li className="p-4 text-sm text-muted-foreground">No more holidays this year</li>}
                {data.holidays.map((h) => <li key={h.id} className="flex items-center gap-2 px-4 py-2.5 text-sm"><CalendarDays className="size-4 text-muted-foreground" />{h.name}{h.optional && <Badge>Optional</Badge>}<span className="ml-auto text-xs text-muted-foreground">{formatDate(h.date, "EEE, d MMM")}</span></li>)}
              </ul>
            </Section>
          )}
          {!canAccess("attendance") && <Card className="p-4 text-sm text-muted-foreground"><Clock className="mb-1 size-4" />Attendance is not part of your plan.</Card>}
        </div>
      </div>
    </>
  );
}
