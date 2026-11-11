"use client";

import * as React from "react";
import { Plus, Star, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, useForm } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Progress, Tabs } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { PerformanceReview } from "@/core/domain/types";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

function Stars({ value, onChange }: { value?: number; onChange?: (n: number) => void }) {
  return (
    <div className="flex gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} onClick={() => onChange?.(n)} aria-label={`${n} star`} className="disabled:cursor-default">
          <Star className={cn("size-5", value && n <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />
        </button>
      ))}
    </div>
  );
}

/** Moves locally while dragging and saves once, when released. */
function ProgressSlider({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = React.useState<number>();
  const commit = () => {
    if (draft !== undefined && draft !== value) onCommit(draft);
    setDraft(undefined);
  };
  return (
    <input type="range" min={0} max={100} step={5} value={draft ?? value} aria-label="Progress" className="flex-1 accent-[var(--primary)]"
      onChange={(e) => setDraft(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
  );
}

export default function PerformancePage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<"goals" | "reviews" | "cycles">("goals");
  const [goalOpen, setGoalOpen] = React.useState(false);
  const [cycleOpen, setCycleOpen] = React.useState(false);
  const [reviewing, setReviewing] = React.useState<{ r: PerformanceReview; as: "self" | "manager" }>();
  const [rv, setRv] = React.useState({ rating: 0, comment: "" });
  const goal = useForm({ userId: "", title: "", description: "", dueDate: shiftDays(today(), 90) });
  const cycle = useForm({ name: "", periodStart: today(), periodEnd: shiftDays(today(), 180) });
  const { data } = useLiveQuery(async () => {
    const [goals, cycles, reviews, isApprover] = await Promise.all([
      api.performance.goals(),
      api.performance.cycles(),
      api.performance.reviews(),
      api.employees.isManagerOfAnyone(),
    ]);
    return { goals, cycles, reviews, isApprover, team: isApprover ? await api.employees.team() : [] };
  }, [user?.id]);
  if (!data || !user) return null;
  const isHr = user.role === "hr_admin";
  const isApprover = data.isApprover;
  const cycleName = (id: string) => data.cycles.find((c) => c.id === id)?.name ?? "";
  const cycleStatus = (id: string) => data.cycles.find((c) => c.id === id)?.status;
  const myReviews = data.reviews.filter((r) => r.userId === user.id);
  const teamReviews = data.reviews.filter((r) => r.userId !== user.id);

  const goalCard = (g: (typeof data.goals)[number]) => (
    <Card key={g.id} className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-medium">{g.title}</p><p className="text-xs text-muted-foreground">{g.userId !== user.id && `${people.name(g.userId)} · `}Due {formatDate(g.dueDate)}</p></div>
        <StatusBadge status={g.status} />
      </div>
      {g.description && <p className="mt-2 text-sm text-muted-foreground">{g.description}</p>}
      <div className="mt-3 flex items-center gap-3">
        <Progress value={g.progress} />
        <span className="w-10 text-right text-sm font-medium">{g.progress}%</span>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <ProgressSlider value={g.progress} onCommit={(n) => run(() => api.performance.setProgress(g.id, n))} />
        <ConfirmButton variant="ghost" size="icon" aria-label="Delete goal" title="Delete goal?" confirmLabel="Delete" onConfirm={() => run(() => api.performance.removeGoal(g.id), "Goal deleted")}><Trash2 /></ConfirmButton>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader title="Performance" actions={<>
        <Button onClick={() => { goal.reset({ userId: user.id, title: "", description: "", dueDate: shiftDays(today(), 90) }); setGoalOpen(true); }}><Plus /> New goal</Button>
        {isHr && <Button variant="outline" onClick={() => setCycleOpen(true)}><Plus /> Review cycle</Button>}
      </>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "goals", label: "Goals" }, { id: "reviews", label: "Reviews", count: myReviews.filter((r) => r.status === "pending_self").length + teamReviews.filter((r) => r.status === "pending_manager").length }, ...(isHr ? [{ id: "cycles" as const, label: "Cycles" }] : [])]} /></div>

      {tab === "goals" && (
        <div className="space-y-5">
          <div>
            <h2 className="mb-2 text-sm font-semibold">My goals</h2>
            {data.goals.filter((g) => g.userId === user.id).length === 0 ? <Card><EmptyState title="No goals yet" /></Card> :
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.goals.filter((g) => g.userId === user.id).map(goalCard)}</div>}
          </div>
          {isApprover && (
            <div>
              <h2 className="mb-2 text-sm font-semibold">Team goals</h2>
              {data.goals.filter((g) => g.userId !== user.id).length === 0 ? <Card><EmptyState title="No team goals" /></Card> :
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{data.goals.filter((g) => g.userId !== user.id).map(goalCard)}</div>}
            </div>
          )}
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-5">
          <Section title="My reviews">
            {myReviews.length === 0 ? <EmptyState title="No reviews yet" /> : (
              <ul className="divide-y">
                {myReviews.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="text-sm">
                      <p className="font-medium">{cycleName(r.cycleId)}</p>
                      <p className="text-xs text-muted-foreground">Reviewer: {people.name(r.reviewerId)}</p>
                      {r.status === "published" && <div className="mt-1 flex items-center gap-2"><Stars value={r.finalRating} /><span className="text-muted-foreground">{r.managerComment}</span></div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      {r.status === "pending_self" && cycleStatus(r.cycleId) === "active" && <Button size="sm" onClick={() => { setRv({ rating: 0, comment: "" }); setReviewing({ r, as: "self" }); }}>Write self review</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {isApprover && (
            <Section title="Team reviews">
              {teamReviews.length === 0 ? <EmptyState title="No team reviews" /> : (
                <ul className="divide-y">
                  {teamReviews.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="text-sm">
                        <p className="font-medium">{people.name(r.userId)} <span className="font-normal text-muted-foreground">· {cycleName(r.cycleId)}</span></p>
                        {r.selfRating && <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">Self: <Stars value={r.selfRating} /></div>}
                        {r.managerRating && <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">Manager: <Stars value={r.managerRating} /></div>}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={r.status} />
                        {r.status === "pending_manager" && cycleStatus(r.cycleId) === "active" && <Button size="sm" onClick={() => { setRv({ rating: 0, comment: "" }); setReviewing({ r, as: "manager" }); }}>Review</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
        </div>
      )}

      {tab === "cycles" && isHr && (
        <div className="grid gap-3 md:grid-cols-2">
          {data.cycles.length === 0 && <Card className="md:col-span-2"><EmptyState title="No review cycles" /></Card>}
          {data.cycles.map((c) => {
            const rs = data.reviews.filter((r) => r.cycleId === c.id);
            const done = rs.filter((r) => r.status === "completed" || r.status === "published").length;
            return (
              <Card key={c.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="font-semibold">{c.name}</p><p className="text-xs text-muted-foreground">{formatDate(c.periodStart)} – {formatDate(c.periodEnd)}</p></div>
                  <StatusBadge status={c.status} />
                </div>
                {rs.length > 0 && <div className="mt-3"><div className="mb-1 flex justify-between text-xs"><span>{done} of {rs.length} complete</span></div><Progress value={(done / rs.length) * 100} /></div>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {c.status === "draft" && <><Button size="sm" onClick={() => run(() => api.performance.startCycle(c.id), "Cycle started")}>Start cycle</Button><Button size="sm" variant="ghost" onClick={() => run(() => api.performance.removeCycle(c.id), "Deleted")}>Delete</Button></>}
                  {c.status === "active" && <ConfirmButton size="sm" variant="outline" title="Close the cycle?" description="No more reviews can be submitted." confirmLabel="Close" onConfirm={() => run(() => api.performance.closeCycle(c.id), "Cycle closed")}>Close cycle</ConfirmButton>}
                  {c.status === "closed" && <ConfirmButton size="sm" title="Publish results?" description="Completed reviews become visible to employees and are locked." confirmLabel="Publish" onConfirm={() => run(() => api.performance.publishCycle(c.id), "Results published")}>Publish & lock</ConfirmButton>}
                  {c.status === "published" && <Badge tone="violet">Locked</Badge>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={goalOpen} onClose={() => setGoalOpen(false)} title="New goal"
        footer={<><Button variant="outline" onClick={() => setGoalOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.performance.saveGoal(goal.values), "Goal created")) setGoalOpen(false); }}>Save</Button></>}>
        <div className="grid gap-4">
          {isApprover && <Field label="For"><Select {...goal.bind("userId")}><option value={user.id}>Myself</option>{data.team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
          <Field label="Goal"><Input {...goal.bind("title")} /></Field>
          <Field label="Description"><Textarea {...goal.bind("description")} /></Field>
          <Field label="Due date"><Input type="date" {...goal.bind("dueDate")} /></Field>
        </div>
      </Dialog>

      <Dialog open={cycleOpen} onClose={() => setCycleOpen(false)} title="New review cycle"
        footer={<><Button variant="outline" onClick={() => setCycleOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.performance.createCycle(cycle.values), "Cycle created")) { setCycleOpen(false); setTab("cycles"); } }}>Create</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input placeholder="Annual Review 2027" {...cycle.bind("name")} /></Field>
          <Field label="Period start"><Input type="date" {...cycle.bind("periodStart")} /></Field>
          <Field label="Period end"><Input type="date" {...cycle.bind("periodEnd")} /></Field>
        </div>
      </Dialog>

      <Dialog open={!!reviewing} onClose={() => setReviewing(undefined)} title={reviewing?.as === "self" ? "Self review" : `Review ${people.name(reviewing?.r.userId)}`}
        footer={<><Button variant="outline" onClick={() => setReviewing(undefined)}>Cancel</Button><Button onClick={async () => {
          if (!reviewing) return;
          const ok = reviewing.as === "self" ? await run(() => api.performance.submitSelf(reviewing.r.id, rv), "Self review submitted") : await run(() => api.performance.submitManager(reviewing.r.id, rv), "Review submitted");
          if (ok) setReviewing(undefined);
        }}>Submit</Button></>}>
        <div className="space-y-4">
          {reviewing?.as === "manager" && reviewing.r.selfComment && (
            <div className="rounded-lg bg-muted p-3 text-sm"><p className="mb-1 flex items-center gap-2 text-xs font-medium">Self review <Stars value={reviewing.r.selfRating} /></p>{reviewing.r.selfComment}</div>
          )}
          <div><p className="mb-1 text-sm font-medium">Rating</p><Stars value={rv.rating} onChange={(n) => setRv({ ...rv, rating: n })} /></div>
          <Field label="Comments"><Textarea value={rv.comment} onChange={(e) => setRv({ ...rv, comment: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}
