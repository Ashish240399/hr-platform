"use client";

import * as React from "react";
import { CalendarClock, MessageSquareQuote, Plus, Star, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, useForm } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Progress, Tabs } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { OneOnOne, PerformanceReview } from "@/core/domain/types";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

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
  const [tab, setTab] = React.useState<"goals" | "reviews" | "oneonones" | "feedback" | "cycles">("goals");
  const [goalOpen, setGoalOpen] = React.useState(false);
  const [cycleOpen, setCycleOpen] = React.useState(false);
  const [reviewing, setReviewing] = React.useState<{ r: PerformanceReview; as: "self" | "manager" }>();
  const [rv, setRv] = React.useState<{ rating: number; comment: string; answers: string[] }>({ rating: 0, comment: "", answers: [] });
  const [questions, setQuestions] = React.useState("");
  const goal = useForm({ userId: "", title: "", description: "", dueDate: shiftDays(today(), 90) });
  const cycle = useForm({ name: "", periodStart: today(), periodEnd: shiftDays(today(), 180) });
  const { data } = useLiveQuery(async () => {
    const [goals, cycles, reviews, isApprover] = await Promise.all([
      api.performance.goals(),
      api.performance.cycles(),
      api.performance.reviews(),
      api.employees.isManagerOfAnyone(),
    ]);
    const [team, oneOnOnes, feedbackTasks, aboutMe] = await Promise.all([
      isApprover ? api.employees.team() : [],
      api.performance.oneOnOnes(),
      api.performance.myFeedbackTasks(),
      api.performance.feedbackAbout(user!.id),
    ]);
    return { goals, cycles, reviews, isApprover, team, oneOnOnes, feedbackTasks, aboutMe };
  }, [user?.id]);
  if (!data || !user) return <PageSkeleton variant="tabs" />;
  const isHr = user.role === "hr_admin";
  const isApprover = data.isApprover;
  const cycleName = (id: string) => data.cycles.find((c) => c.id === id)?.name ?? "";
  const cycleQuestions = (id?: string) => data.cycles.find((c) => c.id === id)?.questions ?? [];
  const openReview = (r: PerformanceReview, as: "self" | "manager") => { setRv({ rating: 0, comment: "", answers: cycleQuestions(r.cycleId).map(() => "") }); setReviewing({ r, as }); };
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
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "goals", label: "Goals" }, { id: "reviews", label: "Reviews", count: myReviews.filter((r) => r.status === "pending_self").length + teamReviews.filter((r) => r.status === "pending_manager").length }, { id: "oneonones", label: "1:1s", count: data.oneOnOnes.filter((m) => m.status === "scheduled" && m.date <= today()).length }, { id: "feedback", label: "Feedback", count: data.feedbackTasks.filter((f) => f.status === "requested").length }, ...(isHr ? [{ id: "cycles" as const, label: "Cycles" }] : [])]} /></div>

      {tab === "goals" && (
        <div className="space-y-5">
          <div>
            <h2 className="mb-2 text-sm font-semibold">My goals</h2>
            {data.goals.filter((g) => g.userId === user.id).length === 0 ? <Card><EmptyState title="No goals yet" /></Card> :
              <Paginated items={data.goals.filter((g) => g.userId === user.id)} label="goals" variant="card">{(pageItems) => (
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{pageItems.map(goalCard)}</div>
              )}</Paginated>}
          </div>
          {isApprover && (
            <div>
              <h2 className="mb-2 text-sm font-semibold">Team goals</h2>
              {data.goals.filter((g) => g.userId !== user.id).length === 0 ? <Card><EmptyState title="No team goals" /></Card> :
                <Paginated items={data.goals.filter((g) => g.userId !== user.id)} label="goals" variant="card">{(pageItems) => (
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{pageItems.map(goalCard)}</div>
                )}</Paginated>}
            </div>
          )}
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-5">
          <Section title="My reviews">
            {myReviews.length === 0 ? <EmptyState title="No reviews yet" /> : (
              <Paginated items={myReviews} label="reviews">{(pageItems) => (
                <ul className="divide-y">
                  {pageItems.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="text-sm">
                        <p className="font-medium">{cycleName(r.cycleId)}</p>
                        <p className="text-xs text-muted-foreground">Reviewer: {people.name(r.reviewerId)}</p>
                        {r.status === "published" && <div className="mt-1 flex items-center gap-2"><Stars value={r.finalRating} /><span className="text-muted-foreground">{r.managerComment}</span></div>}
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={r.status} />
                        {r.status === "pending_self" && cycleStatus(r.cycleId) === "active" && <Button size="sm" onClick={() => openReview(r, "self")}>Write self review</Button>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}</Paginated>
            )}
          </Section>
          {isApprover && (
            <Section title="Team reviews">
              {teamReviews.length === 0 ? <EmptyState title="No team reviews" /> : (
                <Paginated items={teamReviews} label="reviews">{(pageItems) => (
                  <ul className="divide-y">
                    {pageItems.map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                        <div className="text-sm">
                          <p className="font-medium">{people.name(r.userId)} <span className="font-normal text-muted-foreground">· {cycleName(r.cycleId)}</span></p>
                          {r.selfRating && <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">Self: <Stars value={r.selfRating} /></div>}
                          {r.managerRating && <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">Manager: <Stars value={r.managerRating} /></div>}
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusBadge status={r.status} />
                          {r.status === "pending_manager" && cycleStatus(r.cycleId) === "active" && <Button size="sm" onClick={() => openReview(r, "manager")}>Review</Button>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}</Paginated>
              )}
            </Section>
          )}
        </div>
      )}

      {tab === "oneonones" && <OneOnOnes meetings={data.oneOnOnes} team={data.team} isApprover={isApprover} />}
      {tab === "feedback" && <FeedbackPanel tasks={data.feedbackTasks} aboutMe={data.aboutMe} team={data.team} cycles={data.cycles} isApprover={isApprover} />}

      {tab === "cycles" && isHr && (
        <Paginated items={data.cycles} label="cycles" variant="card">{(pageItems) => (
          <div className="grid gap-3 md:grid-cols-2">
            {data.cycles.length === 0 && <Card className="md:col-span-2"><EmptyState title="No review cycles" /></Card>}
            {pageItems.map((c) => {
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
        )}</Paginated>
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
        footer={<><Button variant="outline" onClick={() => setCycleOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.performance.createCycle({ ...cycle.values, questions: questions.split("\n").map((q) => q.trim()).filter(Boolean) }), "Cycle created")) { setCycleOpen(false); setQuestions(""); setTab("cycles"); } }}>Create</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input placeholder="Annual Review 2027" {...cycle.bind("name")} /></Field>
          <Field label="Period start"><Input type="date" {...cycle.bind("periodStart")} /></Field>
          <Field label="Period end"><Input type="date" {...cycle.bind("periodEnd")} /></Field>
          <Field label="Review questions (optional)" hint="One per line. Asked in both the self and the manager review." className="sm:col-span-2">
            <Textarea rows={4} placeholder={"What were your biggest achievements?\nWhere do you want to grow next?"} value={questions} onChange={(e) => setQuestions(e.target.value)} />
          </Field>
        </div>
      </Dialog>

      <Dialog open={!!reviewing} onClose={() => setReviewing(undefined)} title={reviewing?.as === "self" ? "Self review" : `Review ${people.name(reviewing?.r.userId)}`}
        footer={<><Button variant="outline" onClick={() => setReviewing(undefined)}>Cancel</Button><Button onClick={async () => {
          if (!reviewing) return;
          const input = { rating: rv.rating, comment: rv.comment, answers: rv.answers.length ? rv.answers : undefined };
          const ok = reviewing.as === "self" ? await run(() => api.performance.submitSelf(reviewing.r.id, input), "Self review submitted") : await run(() => api.performance.submitManager(reviewing.r.id, input), "Review submitted");
          if (ok) setReviewing(undefined);
        }}>Submit</Button></>}>
        <div className="space-y-4">
          {reviewing?.as === "manager" && reviewing.r.selfComment && (
            <div className="rounded-lg bg-muted p-3 text-sm"><p className="mb-1 flex items-center gap-2 text-xs font-medium">Self review <Stars value={reviewing.r.selfRating} /></p>{reviewing.r.selfComment}</div>
          )}
          {reviewing?.as === "manager" && reviewing.r.selfAnswers?.length ? (
            <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">{cycleQuestions(reviewing.r.cycleId).map((q, i) => <div key={q}><p className="text-xs font-medium">{q}</p><p>{reviewing.r.selfAnswers?.[i]}</p></div>)}</div>
          ) : null}
          {cycleQuestions(reviewing?.r.cycleId).map((q, i) => (
            <Field key={q} label={q}><Textarea rows={2} value={rv.answers[i] ?? ""} onChange={(e) => setRv({ ...rv, answers: rv.answers.map((a, j) => (j === i ? e.target.value : a)) })} /></Field>
          ))}
          <div><p className="mb-1 text-sm font-medium">Rating</p><Stars value={rv.rating} onChange={(n) => setRv({ ...rv, rating: n })} /></div>
          <Field label="Comments"><Textarea value={rv.comment} onChange={(e) => setRv({ ...rv, comment: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}

function OneOnOnes({ meetings, team, isApprover }: { meetings: OneOnOne[]; team: { id: string; name: string }[]; isApprover: boolean }) {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [scheduling, setScheduling] = React.useState<{ userId: string; date: string; agenda: string }>();
  const [open, setOpen] = React.useState<OneOnOne>();
  const [draft, setDraft] = React.useState<{ agenda: string; notes: string; actionItems: { text: string; done: boolean }[]; newItem: string }>();
  const live = open && meetings.find((m) => m.id === open.id);
  const start = (m: OneOnOne) => { setOpen(m); setDraft({ agenda: m.agenda, notes: m.notes, actionItems: m.actionItems, newItem: "" }); };
  return (
    <>
      <Section title="1:1 meetings" actions={isApprover && <Button size="sm" onClick={() => setScheduling({ userId: team[0]?.id ?? "", date: today(), agenda: "" })}><CalendarClock /> Schedule</Button>}>
        {meetings.length === 0 ? <EmptyState title="No 1:1s yet" description={isApprover ? "Schedule regular check-ins with your reports." : "Your manager schedules 1:1s with you."} /> : (
          <Paginated items={meetings} label="meetings">{(pageItems) => (
            <ul className="divide-y">
              {pageItems.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{m.managerId === user?.id ? people.name(m.userId) : people.name(m.managerId)} <span className="font-normal text-muted-foreground">· {formatDate(m.date, "EEE d MMM yyyy")}</span></p>
                    <p className="text-muted-foreground">{m.agenda || "No agenda yet"}{m.actionItems.length > 0 && ` · ${m.actionItems.filter((a) => a.done).length}/${m.actionItems.length} actions done`}</p>
                  </div>
                  <div className="flex items-center gap-2"><StatusBadge status={m.status} /><Button size="sm" variant="outline" onClick={() => start(m)}>Open</Button></div>
                </li>
              ))}
            </ul>
          )}</Paginated>
        )}
      </Section>

      <Dialog open={!!scheduling} onClose={() => setScheduling(undefined)} title="Schedule a 1:1"
        footer={<><Button variant="outline" onClick={() => setScheduling(undefined)}>Cancel</Button><Button onClick={async () => { if (scheduling && (await run(() => api.performance.scheduleOneOnOne(scheduling), "1:1 scheduled"))) setScheduling(undefined); }}>Schedule</Button></>}>
        {scheduling && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="With"><Select value={scheduling.userId} onChange={(e) => setScheduling({ ...scheduling, userId: e.target.value })}>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Date"><Input type="date" min={today()} value={scheduling.date} onChange={(e) => setScheduling({ ...scheduling, date: e.target.value })} /></Field>
            <Field label="Agenda" className="sm:col-span-2"><Textarea value={scheduling.agenda} onChange={(e) => setScheduling({ ...scheduling, agenda: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!live && !!draft} onClose={() => setOpen(undefined)} wide title={live ? `1:1 · ${formatDate(live.date, "d MMM yyyy")}` : ""} description="Shared between you and your manager."
        footer={live && draft && live.status === "scheduled" ? <>
          <Button variant="ghost" onClick={async () => { if (await run(() => api.performance.cancelOneOnOne(live.id), "Cancelled")) setOpen(undefined); }}>Cancel meeting</Button>
          <Button variant="outline" onClick={() => run(() => api.performance.updateOneOnOne(live.id, { agenda: draft.agenda, notes: draft.notes, actionItems: draft.actionItems }), "Saved")}>Save</Button>
          {live.managerId === user?.id && <Button onClick={async () => { await run(() => api.performance.updateOneOnOne(live.id, { agenda: draft.agenda, notes: draft.notes, actionItems: draft.actionItems })); if (await run(() => api.performance.completeOneOnOne(live.id), "Marked complete")) setOpen(undefined); }}>Complete</Button>}
        </> : undefined}>
        {live && draft && (
          <div className="space-y-4">
            <Field label="Agenda"><Textarea rows={3} disabled={live.status !== "scheduled"} value={draft.agenda} onChange={(e) => setDraft({ ...draft, agenda: e.target.value })} /></Field>
            <Field label="Notes"><Textarea rows={5} disabled={live.status !== "scheduled"} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></Field>
            <div>
              <p className="mb-2 text-sm font-medium">Action items</p>
              <div className="space-y-1.5">
                {draft.actionItems.map((a, i) => <Checkbox key={i} checked={a.done} onChange={(v) => setDraft({ ...draft, actionItems: draft.actionItems.map((x, j) => (j === i ? { ...x, done: v } : x)) })} label={a.text} />)}
              </div>
              {live.status === "scheduled" && (
                <div className="mt-2 flex gap-2">
                  <Input placeholder="Add an action item" value={draft.newItem} onChange={(e) => setDraft({ ...draft, newItem: e.target.value })} />
                  <Button variant="outline" disabled={!draft.newItem.trim()} onClick={() => setDraft({ ...draft, actionItems: [...draft.actionItems, { text: draft.newItem.trim(), done: false }], newItem: "" })}><Plus /></Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}

function FeedbackPanel({ tasks, aboutMe, team, cycles, isApprover }: {
  tasks: import("@/core/domain/types").Feedback[];
  aboutMe: import("@/core/domain/types").Feedback[];
  team: { id: string; name: string }[];
  cycles: { id: string; name: string; status: string }[];
  isApprover: boolean;
}) {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [request, setRequest] = React.useState<{ subjectId: string; reviewerIds: string[]; message: string; anonymous: boolean; cycleId: string }>();
  const [giving, setGiving] = React.useState<{ id: string; subject: string; rating: number; strengths: string; improvements: string }>();
  const [viewing, setViewing] = React.useState<string>();
  const { data: aboutReport } = useLiveQuery(() => (viewing ? api.performance.feedbackAbout(viewing) : Promise.resolve([])), [viewing]);
  const open = tasks.filter((f) => f.status === "requested");
  const card = (f: import("@/core/domain/types").Feedback) => (
    <li key={f.id} className="space-y-1 px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-2"><p className="font-medium">{f.reviewerId ? people.name(f.reviewerId) : "Anonymous colleague"}</p>{f.rating ? <Stars value={f.rating} /> : <StatusBadge status={f.status} />}</div>
      {f.strengths && <p><span className="text-xs font-medium text-success">Strengths</span><br />{f.strengths}</p>}
      {f.improvements && <p><span className="text-xs font-medium text-warning">To improve</span><br />{f.improvements}</p>}
    </li>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Section title="Feedback requested from you">
        {open.length === 0 ? <EmptyState title="Nothing waiting" /> : (
          <Paginated items={open} label="requests">{(pageItems) => (
            <ul className="divide-y">
              {pageItems.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div><p className="font-medium">About {people.name(f.subjectId)}</p><p className="text-muted-foreground">Asked by {people.name(f.requestedBy)}{f.anonymous && " · anonymous"}{f.message && ` · “${f.message}”`}</p></div>
                  <div className="flex gap-2"><Button size="sm" onClick={() => setGiving({ id: f.id, subject: people.name(f.subjectId), rating: 0, strengths: "", improvements: "" })}>Give feedback</Button><Button size="sm" variant="ghost" onClick={() => run(() => api.performance.declineFeedback(f.id), "Declined")}>Decline</Button></div>
                </li>
              ))}
            </ul>
          )}</Paginated>
        )}
      </Section>
      <Section title="Feedback about me" actions={<Button size="sm" variant="outline" onClick={() => setRequest({ subjectId: user!.id, reviewerIds: [], message: "", anonymous: true, cycleId: "" })}><MessageSquareQuote /> Ask for feedback</Button>}>
        {aboutMe.length === 0 ? <EmptyState title="No feedback yet" description="Ask colleagues for 360° feedback." /> : <Paginated items={aboutMe} label="feedback">{(pageItems) => <ul className="divide-y">{pageItems.map(card)}</ul>}</Paginated>}
      </Section>
      {isApprover && team.length > 0 && (
        <Section title="Team feedback" className="lg:col-span-2" actions={<div className="flex gap-2">
          <Select className="h-8 w-48 text-xs" value={viewing ?? ""} onChange={(e) => setViewing(e.target.value || undefined)} aria-label="Team member"><option value="">View feedback for…</option>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Button size="sm" variant="outline" onClick={() => setRequest({ subjectId: viewing ?? team[0].id, reviewerIds: [], message: "", anonymous: false, cycleId: "" })}>Request 360°</Button>
        </div>}>
          {!viewing ? <p className="p-4 text-sm text-muted-foreground">Pick a team member to see their feedback.</p> : (aboutReport ?? []).length === 0 ? <EmptyState title="No feedback yet" /> : <Paginated items={(aboutReport ?? [])} label="feedback" resetKey={viewing}>{(pageItems) => <ul className="divide-y">{pageItems.map(card)}</ul>}</Paginated>}
        </Section>
      )}

      <Dialog open={!!request} onClose={() => setRequest(undefined)} wide title={request?.subjectId === user?.id ? "Ask for feedback" : `Request feedback on ${people.name(request?.subjectId)}`}
        footer={<><Button variant="outline" onClick={() => setRequest(undefined)}>Cancel</Button><Button disabled={!request?.reviewerIds.length} onClick={async () => { if (request && (await run(() => api.performance.requestFeedback(request), "Requests sent"))) setRequest(undefined); }}>Send</Button></>}>
        {request && (
          <div className="space-y-4">
            {request.subjectId !== user?.id && <Field label="About"><Select value={request.subjectId} onChange={(e) => setRequest({ ...request, subjectId: e.target.value })}>{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
            <div>
              <p className="mb-2 text-sm font-medium">Reviewers</p>
              <div className="grid max-h-56 gap-1.5 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
                {people.active.filter((p) => p.id !== request.subjectId).map((p) => <Checkbox key={p.id} checked={request.reviewerIds.includes(p.id)} onChange={(v) => setRequest({ ...request, reviewerIds: v ? [...request.reviewerIds, p.id] : request.reviewerIds.filter((x) => x !== p.id) })} label={p.name} />)}
              </div>
            </div>
            {cycles.some((c) => c.status === "active") && <Field label="Link to review cycle (optional)"><Select value={request.cycleId} onChange={(e) => setRequest({ ...request, cycleId: e.target.value })}><option value="">—</option>{cycles.filter((c) => c.status === "active").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
            <Field label="Message (optional)"><Input value={request.message} onChange={(e) => setRequest({ ...request, message: e.target.value })} /></Field>
            <Checkbox checked={request.anonymous} onChange={(v) => setRequest({ ...request, anonymous: v })} label="Hide reviewer names from the person (managers and HR still see them)" />
          </div>
        )}
      </Dialog>

      <Dialog open={!!giving} onClose={() => setGiving(undefined)} title={`Feedback for ${giving?.subject ?? ""}`}
        footer={<><Button variant="outline" onClick={() => setGiving(undefined)}>Cancel</Button><Button onClick={async () => { if (giving && (await run(() => api.performance.giveFeedback(giving.id, giving), "Feedback submitted"))) setGiving(undefined); }}>Submit</Button></>}>
        {giving && (
          <div className="space-y-4">
            <div><p className="mb-1 text-sm font-medium">Overall</p><Stars value={giving.rating} onChange={(n) => setGiving({ ...giving, rating: n })} /></div>
            <Field label="Strengths"><Textarea value={giving.strengths} onChange={(e) => setGiving({ ...giving, strengths: e.target.value })} /></Field>
            <Field label="What could they improve?"><Textarea value={giving.improvements} onChange={(e) => setGiving({ ...giving, improvements: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
    </div>
  );
}
