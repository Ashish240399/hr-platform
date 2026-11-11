"use client";

import * as React from "react";
import { CalendarClock, ExternalLink, Pencil, Plus, Star, UserCheck } from "lucide-react";
import { EmptyState, PageHeader, TempPasswordDialog } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Candidate, CandidateStage, Interview, InterviewScorecard, JobOpening } from "@/core/domain/types";
import { FileLink, FileUpload } from "@/components/workspace/files";
import { useApp } from "@/providers/app-provider";
import { CANDIDATE_STAGES } from "@/core/domain/constants";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { api, type UploadedFile } from "@/lib/api/client";
import { cn, humanize, money } from "@/lib/utils";
import { PageSkeleton } from "@/components/shared/page-skeleton";

type JobForm = { title: string; departmentId: string; locationId: string; hiringManagerId: string; employmentType: JobOpening["employmentType"]; openings: number; status: JobOpening["status"]; description: string };

const REC_LABEL: Record<InterviewScorecard["recommendation"], string> = { strong_yes: "Strong yes", yes: "Yes", no: "No", strong_no: "Strong no" };

export default function RecruitmentPage() {
  const { user, company } = useApp();
  const people = usePeople();
  const [resume, setResume] = React.useState<UploadedFile>();
  const [scheduling, setScheduling] = React.useState<{ candidateId: string; interviewerIds: string[]; scheduledAt: string; durationMinutes: number; mode: Interview["mode"]; where: string; round: string }>();
  const [scoring, setScoring] = React.useState<{ id: string; rating: number; recommendation: InterviewScorecard["recommendation"]; notes: string }>();
  const run = useAction();
  const [jobId, setJobId] = React.useState<string>();
  const [job, setJob] = React.useState<{ id?: string; v: JobForm }>();
  const [cand, setCand] = React.useState<Candidate>();
  const [adding, setAdding] = React.useState(false);
  const [nc, setNc] = React.useState({ name: "", email: "", phone: "", source: "careers_page" as Candidate["source"], expectedCtc: "" });
  const [hire, setHire] = React.useState({ joiningDate: shiftDays(today(), 15), annualCtc: "" });
  const [hired, setHired] = React.useState<{ password: string; email: string }>();
  const { data } = useLiveQuery(async () => {
    const [canManage, jobs, candidates, departments, locations, interviews] = await Promise.all([
      api.recruitment.canManage(),
      api.recruitment.jobs(),
      api.recruitment.candidates(),
      api.organization.departments(),
      api.organization.locations(),
      api.recruitment.interviews(),
    ]);
    return { canManage, jobs, candidates, departments, locations, interviews };
  });
  if (!data) return <PageSkeleton variant="cards" />;
  const canManage = data.canManage;
  const current = data.jobs.find((j) => j.id === jobId) ?? data.jobs[0];
  const candidates = data.candidates.filter((c) => c.jobId === current?.id);
  const liveCand = cand && data.candidates.find((c) => c.id === cand.id);
  const candInterviews = liveCand ? data.interviews.filter((i) => i.candidateId === liveCand.id) : [];
  const myInterviews = data.interviews.filter((i) => i.status === "scheduled" && i.interviewerIds.includes(user?.id ?? "") && !i.scorecards.some((s) => s.interviewerId === user?.id));
  const candName = (id: string) => data.candidates.find((c) => c.id === id)?.name ?? "Candidate";
  const careersUrl = company ? `/careers/${company.slug}` : undefined;

  return (
    <>
      <PageHeader title="Hiring" description={canManage ? "Openings and candidate pipeline." : "Openings where you are the hiring manager."}
        actions={<>{canManage && careersUrl && <a href={careersUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted"><ExternalLink className="size-4" /> Careers page</a>}{canManage && <Button onClick={() => setJob({ v: { title: "", departmentId: "", locationId: "", hiringManagerId: "", employmentType: "full_time", openings: 1, status: "open", description: "" } })}><Plus /> New opening</Button>}</>} />
      {myInterviews.length > 0 && (
        <Card className="mb-4 p-4">
          <p className="mb-2 text-sm font-semibold">Interviews you are taking</p>
          <Paginated items={myInterviews} label="interviews" footerClassName="-mx-4 mt-3 -mb-4">{(pageItems) => (
            <ul className="space-y-1.5 text-sm">
              {pageItems.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span><b>{candName(i.candidateId)}</b> · {i.round} · {i.scheduledAt.replace("T", " ").slice(0, 16)} · {i.mode}{i.where && ` · ${i.where}`}</span>
                  <Button size="sm" variant="outline" onClick={() => setScoring({ id: i.id, rating: 0, recommendation: "yes", notes: "" })}>Submit scorecard</Button>
                </li>
              ))}
            </ul>
          )}</Paginated>
        </Card>
      )}
      {data.jobs.length === 0 ? <Card><EmptyState title="No openings" /></Card> : (
        <div className="space-y-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {data.jobs.map((j) => (
              <button key={j.id} onClick={() => setJobId(j.id)} className={cn("shrink-0 rounded-xl border bg-card px-4 py-2.5 text-left", j.id === current?.id && "border-primary ring-1 ring-primary")}>
                <p className="text-sm font-medium">{j.title}</p>
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><StatusBadge status={j.status} /> {data.candidates.filter((c) => c.jobId === j.id && c.stage !== "rejected").length} active · {j.openings} opening(s)</p>
              </button>
            ))}
          </div>
          {current && (
            <Card className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{current.title}</p>
                  <p className="text-sm text-muted-foreground">{data.departments.find((d) => d.id === current.departmentId)?.name ?? "—"} · {data.locations.find((l) => l.id === current.locationId)?.name ?? "—"} · {humanize(current.employmentType)} · Hiring manager: {people.name(current.hiringManagerId)}</p>
                  {current.description && <p className="mt-1 text-sm">{current.description}</p>}
                  <p className="mt-2 flex flex-wrap gap-1.5 text-xs">{CANDIDATE_STAGES.map((st) => <Badge key={st}>{humanize(st)} {candidates.filter((c) => c.stage === st).length}</Badge>)}</p>
                </div>
                {canManage && <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setJob({ id: current.id, v: { title: current.title, departmentId: current.departmentId ?? "", locationId: current.locationId ?? "", hiringManagerId: current.hiringManagerId ?? "", employmentType: current.employmentType, openings: current.openings, status: current.status, description: current.description } })}><Pencil /> Edit</Button>
                  <Button size="sm" disabled={current.status !== "open"} onClick={() => { setNc({ name: "", email: "", phone: "", source: "careers_page", expectedCtc: "" }); setResume(undefined); setAdding(true); }}><Plus /> Candidate</Button>
                </div>}
              </div>
            </Card>
          )}
          <div className="flex gap-3 overflow-x-auto pb-2">
            {CANDIDATE_STAGES.map((stage) => {
              const list = candidates.filter((c) => c.stage === stage);
              return (
                <div key={stage} className="w-64 shrink-0 rounded-xl bg-muted/60 p-2">
                  <p className="mb-2 flex items-center justify-between px-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{stage}<span>{list.length}</span></p>
                  <div className="space-y-2">
                    {list.map((c) => (
                      <button key={c.id} onClick={() => { setCand(c); setHire({ joiningDate: shiftDays(today(), 15), annualCtc: String(c.expectedCtc ?? "") }); }} className="w-full rounded-lg border bg-card p-3 text-left text-sm shadow-sm hover:border-primary">
                        <p className="font-medium">{c.name}</p>
                        <p className="text-xs text-muted-foreground">{humanize(c.source)}{c.expectedCtc ? ` · ${money(c.expectedCtc)}` : ""}</p>
                        {c.rating && <p className="mt-1 flex">{Array.from({ length: c.rating }).map((_, i) => <Star key={i} className="size-3 fill-amber-400 text-amber-400" />)}</p>}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Dialog open={!!liveCand} onClose={() => setCand(undefined)} title={liveCand?.name ?? ""} description={liveCand ? `${liveCand.email}${liveCand.phone ? ` · ${liveCand.phone}` : ""}` : undefined}>
        {liveCand && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={liveCand.stage} /><Badge>{humanize(liveCand.source)}</Badge>{liveCand.expectedCtc && <Badge>Expects {money(liveCand.expectedCtc)}</Badge>}{liveCand.resumeFileId && <FileLink id={liveCand.resumeFileId} name="Resume" />}</div>
            {liveCand.coverNote && <p className="rounded-lg bg-muted p-3 text-sm whitespace-pre-line">{liveCand.coverNote}</p>}
            <div>
              <div className="mb-1 flex items-center justify-between"><p className="text-sm font-medium">Interviews</p>{canManage && liveCand.stage !== "hired" && liveCand.stage !== "rejected" && <Button size="sm" variant="outline" onClick={() => setScheduling({ candidateId: liveCand.id, interviewerIds: current?.hiringManagerId ? [current.hiringManagerId] : [], scheduledAt: `${shiftDays(today(), 2)}T11:00`, durationMinutes: 45, mode: "video", where: "", round: "Technical" })}><CalendarClock /> Schedule</Button>}</div>
              {candInterviews.length === 0 ? <p className="text-sm text-muted-foreground">None yet</p> : (
                <ul className="space-y-2">
                  {candInterviews.map((i) => (
                    <li key={i.id} className="rounded-lg border p-2.5 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span><b>{i.round}</b> · {i.scheduledAt.replace("T", " ").slice(0, 16)} · {i.interviewerIds.map((x) => people.name(x)).join(", ")}</span>
                        <span className="flex items-center gap-1.5"><StatusBadge status={i.status} />{canManage && i.status === "scheduled" && <Button size="sm" variant="ghost" onClick={() => run(() => api.recruitment.cancelInterview(i.id), "Interview cancelled")}>Cancel</Button>}</span>
                      </div>
                      {i.scorecards.map((sc) => <p key={sc.interviewerId} className="mt-1 text-xs text-muted-foreground"><b className="text-foreground">{people.name(sc.interviewerId)}</b>: {REC_LABEL[sc.recommendation]} · {sc.rating}/5 — {sc.notes}</p>)}
                      {i.status === "scheduled" && i.interviewerIds.includes(user?.id ?? "") && !i.scorecards.some((x) => x.interviewerId === user?.id) && <Button size="sm" className="mt-2" onClick={() => setScoring({ id: i.id, rating: 0, recommendation: "yes", notes: "" })}>Submit scorecard</Button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {canManage && liveCand.stage !== "hired" && (
              <Field label="Stage">
                <Select value={liveCand.stage} onChange={(e) => run(() => api.recruitment.moveCandidate(liveCand.id, e.target.value as CandidateStage), "Stage updated")}>
                  {CANDIDATE_STAGES.filter((s) => s !== "hired").map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                </Select>
              </Field>
            )}
            <div>
              <p className="mb-1 text-sm font-medium">Rating</p>
              <div className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} star`} onClick={() => run(() => api.recruitment.updateCandidate(liveCand.id, { rating: n }))}><Star className={cn("size-5", liveCand.rating && n <= liveCand.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} /></button>)}</div>
            </div>
            <Field label="Notes"><Textarea defaultValue={liveCand.notes} key={liveCand.id} onBlur={(e) => e.target.value !== (liveCand.notes ?? "") && run(() => api.recruitment.updateCandidate(liveCand.id, { notes: e.target.value }), "Notes saved")} /></Field>
            {canManage && liveCand.stage === "offer" && (
              <div className="rounded-lg border p-3">
                <p className="mb-2 flex items-center gap-2 text-sm font-medium"><UserCheck className="size-4" /> Convert to employee</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Joining date"><Input type="date" value={hire.joiningDate} onChange={(e) => setHire({ ...hire, joiningDate: e.target.value })} /></Field>
                  <Field label="Annual CTC (₹)"><Input type="number" value={hire.annualCtc} onChange={(e) => setHire({ ...hire, annualCtc: e.target.value })} /></Field>
                </div>
                <Button className="mt-3" variant="success" onClick={async () => {
                  const r = await run(() => api.recruitment.hire(liveCand.id, { joiningDate: hire.joiningDate, annualCtc: hire.annualCtc ? Number(hire.annualCtc) : undefined }), "Hired! Employee account created");
                  if (r) { setCand(undefined); setHired({ password: r.temporaryPassword, email: liveCand.email }); }
                }}>Hire</Button>
              </div>
            )}
          </div>
        )}
      </Dialog>

      <Dialog open={adding} onClose={() => setAdding(false)} title={`Add candidate — ${current?.title ?? ""}`}
        footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={async () => { if (current && await run(() => api.recruitment.addCandidate({ ...nc, jobId: current.id, expectedCtc: nc.expectedCtc ? Number(nc.expectedCtc) : undefined, resumeFileId: resume?.id }), "Candidate added")) setAdding(false); }}>Add</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={nc.email} onChange={(e) => setNc({ ...nc, email: e.target.value })} /></Field>
          <Field label="Phone"><Input value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} /></Field>
          <Field label="Source"><Select value={nc.source} onChange={(e) => setNc({ ...nc, source: e.target.value as Candidate["source"] })}>{["careers_page", "referral", "linkedin", "agency", "other"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field>
          <Field label="Expected CTC (₹)"><Input type="number" value={nc.expectedCtc} onChange={(e) => setNc({ ...nc, expectedCtc: e.target.value })} /></Field>
          <Field label="Resume" className="sm:col-span-2"><FileUpload purpose="resume" value={resume} onChange={setResume} label="Upload resume" /></Field>
        </div>
      </Dialog>

      <Dialog open={!!scheduling} onClose={() => setScheduling(undefined)} wide title={`Schedule interview — ${candName(scheduling?.candidateId ?? "")}`} description="The candidate and interviewers get an email invite."
        footer={<><Button variant="outline" onClick={() => setScheduling(undefined)}>Cancel</Button><Button disabled={!scheduling?.interviewerIds.length} onClick={async () => { if (scheduling && (await run(() => api.recruitment.scheduleInterview(scheduling), "Interview scheduled"))) setScheduling(undefined); }}>Schedule</Button></>}>
        {scheduling && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Round"><Input value={scheduling.round} onChange={(e) => setScheduling({ ...scheduling, round: e.target.value })} /></Field>
            <Field label="When"><Input type="datetime-local" value={scheduling.scheduledAt} onChange={(e) => setScheduling({ ...scheduling, scheduledAt: e.target.value })} /></Field>
            <Field label="Duration (minutes)"><Input type="number" min={15} step={15} value={scheduling.durationMinutes} onChange={(e) => setScheduling({ ...scheduling, durationMinutes: Number(e.target.value) })} /></Field>
            <Field label="Mode"><Select value={scheduling.mode} onChange={(e) => setScheduling({ ...scheduling, mode: e.target.value as Interview["mode"] })}><option value="video">Video call</option><option value="phone">Phone</option><option value="onsite">On-site</option></Select></Field>
            <Field label={scheduling.mode === "onsite" ? "Address" : "Meeting link / number"} className="sm:col-span-2"><Input value={scheduling.where} onChange={(e) => setScheduling({ ...scheduling, where: e.target.value })} /></Field>
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium">Interviewers</p>
              <div className="grid max-h-48 gap-1.5 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
                {people.active.map((p) => (
                  <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={scheduling.interviewerIds.includes(p.id)} onChange={(e) => setScheduling({ ...scheduling, interviewerIds: e.target.checked ? [...scheduling.interviewerIds, p.id] : scheduling.interviewerIds.filter((x) => x !== p.id) })} />{p.name}</label>
                ))}
              </div>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!scoring} onClose={() => setScoring(undefined)} title="Interview scorecard"
        footer={<><Button variant="outline" onClick={() => setScoring(undefined)}>Cancel</Button><Button onClick={async () => { if (scoring && (await run(() => api.recruitment.submitScorecard(scoring.id, scoring), "Scorecard submitted"))) setScoring(undefined); }}>Submit</Button></>}>
        {scoring && (
          <div className="space-y-4">
            <div><p className="mb-1 text-sm font-medium">Rating</p><div className="flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} star`} onClick={() => setScoring({ ...scoring, rating: n })}><Star className={cn("size-5", n <= scoring.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} /></button>)}</div></div>
            <Field label="Recommendation"><Select value={scoring.recommendation} onChange={(e) => setScoring({ ...scoring, recommendation: e.target.value as InterviewScorecard["recommendation"] })}>{Object.entries(REC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Notes"><Textarea rows={5} value={scoring.notes} onChange={(e) => setScoring({ ...scoring, notes: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!job} onClose={() => setJob(undefined)} wide title={job?.id ? "Edit opening" : "New opening"}
        footer={<><Button variant="outline" onClick={() => setJob(undefined)}>Cancel</Button><Button onClick={async () => { if (job) { const r = await run(() => api.recruitment.saveJob(job.v, job.id), "Opening saved"); if (r) { setJob(undefined); setJobId(r.id); } } }}>Save</Button></>}>
        {job && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" className="sm:col-span-2"><Input value={job.v.title} onChange={(e) => setJob({ ...job, v: { ...job.v, title: e.target.value } })} /></Field>
            <Field label="Department"><Select value={job.v.departmentId} onChange={(e) => setJob({ ...job, v: { ...job.v, departmentId: e.target.value } })}><option value="">—</option>{data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Location"><Select value={job.v.locationId} onChange={(e) => setJob({ ...job, v: { ...job.v, locationId: e.target.value } })}><option value="">—</option>{data.locations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
            <Field label="Hiring manager"><Select value={job.v.hiringManagerId} onChange={(e) => setJob({ ...job, v: { ...job.v, hiringManagerId: e.target.value } })}><option value="">—</option>{people.active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Openings"><Input type="number" min={1} value={job.v.openings} onChange={(e) => setJob({ ...job, v: { ...job.v, openings: Number(e.target.value) } })} /></Field>
            <Field label="Type"><Select value={job.v.employmentType} onChange={(e) => setJob({ ...job, v: { ...job.v, employmentType: e.target.value as JobForm["employmentType"] } })}><option value="full_time">Full time</option><option value="part_time">Part time</option><option value="contract">Contract</option><option value="intern">Intern</option></Select></Field>
            <Field label="Status"><Select value={job.v.status} onChange={(e) => setJob({ ...job, v: { ...job.v, status: e.target.value as JobForm["status"] } })}><option value="open">Open</option><option value="on_hold">On hold</option><option value="closed">Closed</option></Select></Field>
            <Field label="Description" className="sm:col-span-2"><Textarea value={job.v.description} onChange={(e) => setJob({ ...job, v: { ...job.v, description: e.target.value } })} /></Field>
          </div>
        )}
      </Dialog>
      <TempPasswordDialog password={hired?.password} email={hired?.email} onClose={() => setHired(undefined)} />
    </>
  );
}
