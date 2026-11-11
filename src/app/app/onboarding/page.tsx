"use client";

import * as React from "react";
import { CheckCircle2, Circle, LogOut, Plus } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar, Progress, Tabs } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { ChecklistKind, ChecklistTask, Separation } from "@/core/domain/types";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { cn, humanize } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function OnboardingPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<ChecklistKind | "exits">("onboarding");
  const [start, setStart] = React.useState<{ userId: string; kind: ChecklistKind }>();
  const [resign, setResign] = React.useState(false);
  const [r, setR] = React.useState({ lastWorkingDay: shiftDays(today(), 60), reason: "" });
  const [exit, setExit] = React.useState<{ id: string; v: Omit<NonNullable<Separation["exitInterview"]>, "at"> }>();
  const [newTask, setNewTask] = React.useState<{ userId: string; kind: ChecklistKind; title: string; owner: ChecklistTask["owner"] }>();
  const { data } = useLiveQuery(async () => {
    const [tasks, separations, toggleable] = await Promise.all([api.lifecycle.tasks(), api.lifecycle.separations(), api.lifecycle.toggleableIds()]);
    return { tasks, separations, canToggle: new Set(toggleable) };
  }, [user?.id]);
  if (!data || !user) return <PageSkeleton variant="table" />;
  const isHr = user.role === "hr_admin";
  const mySep = data.separations.find((s) => s.userId === user.id && (s.status === "pending" || s.status === "approved"));

  const kind = tab === "exits" ? "offboarding" : tab;
  const tasks = data.tasks.filter((t) => t.kind === kind);
  const byUser = [...new Set(tasks.map((t) => t.userId))];

  return (
    <>
      <PageHeader title="Onboarding & exit" actions={<>
        {isHr && <Button onClick={() => setStart({ userId: "", kind: "onboarding" })}><Plus /> Start checklist</Button>}
        {!isHr && !mySep && <Button variant="outline" onClick={() => setResign(true)}><LogOut /> Resign</Button>}
      </>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "onboarding", label: "Onboarding" }, { id: "offboarding", label: "Offboarding" }, { id: "exits", label: "Resignations", count: data.separations.filter((s) => s.status === "pending").length }]} /></div>

      {tab !== "exits" && (
        byUser.length === 0 ? <Card><EmptyState title={`No ${tab} checklists`} /></Card> : (
          <Paginated items={byUser} label="people" variant="card">{(pageItems) => (
            <div className="grid gap-4 lg:grid-cols-2">
              {pageItems.map((uid) => {
                const list = tasks.filter((t) => t.userId === uid);
                const done = list.filter((t) => t.done).length;
                return (
                  <Section key={uid} title={people.name(uid)} actions={isHr && <Button size="sm" variant="ghost" onClick={() => setNewTask({ userId: uid, kind: kind as ChecklistKind, title: "", owner: "hr" })}><Plus /> Task</Button>}>
                    <div className="px-4 pt-3"><div className="mb-1 flex justify-between text-xs text-muted-foreground"><span>{done} of {list.length} done</span>{people.byId.get(uid)?.joiningDate && tab === "onboarding" && <span>Joined {formatDate(people.byId.get(uid)!.joiningDate)}</span>}</div><Progress value={(done / list.length) * 100} /></div>
                    <ul className="divide-y">
                      {list.map((t) => {
                        const can = data.canToggle.has(t.id);
                        return (
                          <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
                            <button disabled={!can} onClick={() => run(() => api.lifecycle.toggle(t.id))} aria-label={t.done ? "Mark not done" : "Mark done"} className="disabled:opacity-40">
                              {t.done ? <CheckCircle2 className="size-5 text-success" /> : <Circle className="size-5 text-muted-foreground" />}
                            </button>
                            <span className={cn("flex-1 text-sm", t.done && "text-muted-foreground line-through")}>{t.title}</span>
                            <Badge>{t.owner.toUpperCase()}</Badge>
                            <span className={cn("w-16 text-right text-xs", !t.done && t.dueDate && t.dueDate < today() ? "text-danger" : "text-muted-foreground")}>{formatDate(t.dueDate, "d MMM")}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </Section>
                );
              })}
            </div>
          )}</Paginated>
        )
      )}

      {tab === "exits" && (
        <Section title="Resignations">
          {data.separations.length === 0 ? <EmptyState title="No resignations" /> : (
            <Paginated items={data.separations} label="separations">{(pageItems) => (
              <ul className="divide-y">
                {pageItems.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Avatar name={people.name(s.userId)} className="size-8" />
                      <div className="text-sm">
                        <p className="font-medium">{people.name(s.userId)} <span className="font-normal text-muted-foreground">· last day {formatDate(s.lastWorkingDay)}</span></p>
                        <p className="text-muted-foreground">{s.reason}</p>
                        {s.exitInterview && (isHr || s.userId === user.id) && <p className="mt-1 text-xs text-muted-foreground">Exit interview: {humanize(s.exitInterview.primaryReason)} · {s.exitInterview.rating}/5 · {s.exitInterview.wouldRejoin ? "would rejoin" : "would not rejoin"}{isHr && ` — “${s.exitInterview.feedback}”`}</p>}
                        {isHr && s.status === "approved" && <p className="mt-1 text-xs text-muted-foreground">Full & final settlement: Payroll → Full & final</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={s.status} />
                      {isHr && s.status === "pending" && <><Button size="sm" variant="success" onClick={() => run(() => api.lifecycle.review(s.id, true), "Accepted; exit checklist created")}>Accept</Button><Button size="sm" variant="outline" onClick={() => run(() => api.lifecycle.review(s.id, false), "Rejected")}>Reject</Button></>}
                      {isHr && s.status === "approved" && <ConfirmButton size="sm" title="Complete exit?" description="The account is deactivated and the seat is freed. All exit tasks must be done and assets returned." confirmLabel="Complete exit" onConfirm={() => run(() => api.lifecycle.complete(s.id), "Exit completed")}>Complete exit</ConfirmButton>}
                      {s.userId === user.id && s.status === "pending" && <Button size="sm" variant="ghost" onClick={() => run(() => api.lifecycle.withdraw(s.id), "Resignation withdrawn")}>Withdraw</Button>}
                      {s.userId === user.id && s.status === "approved" && !s.exitInterview && <Button size="sm" onClick={() => setExit({ id: s.id, v: { primaryReason: "growth", wouldRejoin: true, rating: 4, feedback: "" } })}>Exit interview</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}</Paginated>
          )}
        </Section>
      )}

      <Dialog open={!!start} onClose={() => setStart(undefined)} title="Start a checklist" description="Creates the default task list for the employee."
        footer={<><Button variant="outline" onClick={() => setStart(undefined)}>Cancel</Button><Button onClick={async () => { if (start && await run(() => api.lifecycle.start(start.userId, start.kind), "Checklist created")) { setTab(start.kind); setStart(undefined); } }}>Create</Button></>}>
        {start && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Employee"><Select value={start.userId} onChange={(e) => setStart({ ...start, userId: e.target.value })}><option value="">Choose…</option>{people.active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Type"><Select value={start.kind} onChange={(e) => setStart({ ...start, kind: e.target.value as ChecklistKind })}><option value="onboarding">Onboarding</option><option value="offboarding">Offboarding</option></Select></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!newTask} onClose={() => setNewTask(undefined)} title="Add task"
        footer={<><Button variant="outline" onClick={() => setNewTask(undefined)}>Cancel</Button><Button onClick={async () => { if (newTask && await run(() => api.lifecycle.addTask(newTask), "Task added")) setNewTask(undefined); }}>Add</Button></>}>
        {newTask && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Task" className="sm:col-span-2"><Input value={newTask.title} onChange={(e) => setNewTask({ ...newTask, title: e.target.value })} /></Field>
            <Field label="Owner"><Select value={newTask.owner} onChange={(e) => setNewTask({ ...newTask, owner: e.target.value as ChecklistTask["owner"] })}>{["hr", "manager", "it", "employee", "finance"].map((o) => <option key={o} value={o}>{humanize(o)}</option>)}</Select></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!exit} onClose={() => setExit(undefined)} title="Exit interview" description="Your honest feedback helps us improve. HR sees your answers."
        footer={<><Button variant="outline" onClick={() => setExit(undefined)}>Cancel</Button><Button onClick={async () => { if (exit && (await run(() => api.lifecycle.submitExitInterview(exit.id, exit.v), "Thank you for your feedback"))) setExit(undefined); }}>Submit</Button></>}>
        {exit && (
          <div className="space-y-4">
            <Field label="Main reason for leaving">
              <Select value={exit.v.primaryReason} onChange={(e) => setExit({ ...exit, v: { ...exit.v, primaryReason: e.target.value as typeof exit.v.primaryReason } })}>
                {["compensation", "growth", "manager", "work_life", "relocation", "higher_studies", "other"].map((r) => <option key={r} value={r}>{humanize(r)}</option>)}
              </Select>
            </Field>
            <Field label="Overall experience (1–5)"><Input type="number" min={1} max={5} value={exit.v.rating} onChange={(e) => setExit({ ...exit, v: { ...exit.v, rating: Number(e.target.value) } })} /></Field>
            <Field label="Would you consider rejoining?"><Select value={exit.v.wouldRejoin ? "yes" : "no"} onChange={(e) => setExit({ ...exit, v: { ...exit.v, wouldRejoin: e.target.value === "yes" } })}><option value="yes">Yes</option><option value="no">No</option></Select></Field>
            <Field label="What could we do better?"><Textarea value={exit.v.feedback} onChange={(e) => setExit({ ...exit, v: { ...exit.v, feedback: e.target.value } })} /></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={resign} onClose={() => setResign(false)} title="Submit resignation" description="HR and your manager are notified."
        footer={<><Button variant="outline" onClick={() => setResign(false)}>Cancel</Button><Button variant="danger" onClick={async () => { if (await run(() => api.lifecycle.resign(r), "Resignation submitted")) { setResign(false); setTab("exits"); } }}>Submit</Button></>}>
        <div className="space-y-4">
          <Field label="Proposed last working day"><Input type="date" min={shiftDays(today(), 1)} value={r.lastWorkingDay} onChange={(e) => setR({ ...r, lastWorkingDay: e.target.value })} /></Field>
          <Field label="Reason"><Textarea value={r.reason} onChange={(e) => setR({ ...r, reason: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}
