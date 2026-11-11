"use client";

import * as React from "react";
import { Pencil, Plus, Star, UserCheck } from "lucide-react";
import { EmptyState, PageHeader, TempPasswordDialog } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Candidate, CandidateStage, JobOpening } from "@/core/domain/types";
import { CANDIDATE_STAGES } from "@/core/services/talent";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { cn, humanize, money } from "@/lib/utils";

type JobForm = { title: string; departmentId: string; locationId: string; hiringManagerId: string; employmentType: JobOpening["employmentType"]; openings: number; status: JobOpening["status"]; description: string };

export default function RecruitmentPage() {
  const people = usePeople();
  const run = useAction();
  const [jobId, setJobId] = React.useState<string>();
  const [job, setJob] = React.useState<{ id?: string; v: JobForm }>();
  const [cand, setCand] = React.useState<Candidate>();
  const [adding, setAdding] = React.useState(false);
  const [nc, setNc] = React.useState({ name: "", email: "", phone: "", source: "careers_page" as Candidate["source"], expectedCtc: "" });
  const [hire, setHire] = React.useState({ joiningDate: shiftDays(today(), 15), annualCtc: "" });
  const [hired, setHired] = React.useState<{ password: string; email: string }>();
  const { data } = useLiveQuery(async () => {
    const [canManage, jobs, candidates, departments, locations] = await Promise.all([
      api.recruitment.canManage(),
      api.recruitment.jobs(),
      api.recruitment.candidates(),
      api.organization.departments(),
      api.organization.locations(),
    ]);
    return { canManage, jobs, candidates, departments, locations };
  });
  if (!data) return null;
  const canManage = data.canManage;
  const current = data.jobs.find((j) => j.id === jobId) ?? data.jobs[0];
  const candidates = data.candidates.filter((c) => c.jobId === current?.id);
  const liveCand = cand && data.candidates.find((c) => c.id === cand.id);

  return (
    <>
      <PageHeader title="Hiring" description={canManage ? "Openings and candidate pipeline." : "Openings where you are the hiring manager."}
        actions={canManage && <Button onClick={() => setJob({ v: { title: "", departmentId: "", locationId: "", hiringManagerId: "", employmentType: "full_time", openings: 1, status: "open", description: "" } })}><Plus /> New opening</Button>} />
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
                </div>
                {canManage && <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setJob({ id: current.id, v: { title: current.title, departmentId: current.departmentId ?? "", locationId: current.locationId ?? "", hiringManagerId: current.hiringManagerId ?? "", employmentType: current.employmentType, openings: current.openings, status: current.status, description: current.description } })}><Pencil /> Edit</Button>
                  <Button size="sm" disabled={current.status !== "open"} onClick={() => { setNc({ name: "", email: "", phone: "", source: "careers_page", expectedCtc: "" }); setAdding(true); }}><Plus /> Candidate</Button>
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
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={liveCand.stage} /><Badge>{humanize(liveCand.source)}</Badge>{liveCand.expectedCtc && <Badge>Expects {money(liveCand.expectedCtc)}</Badge>}</div>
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
        footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button onClick={async () => { if (current && await run(() => api.recruitment.addCandidate({ ...nc, jobId: current.id, expectedCtc: nc.expectedCtc ? Number(nc.expectedCtc) : undefined }), "Candidate added")) setAdding(false); }}>Add</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={nc.email} onChange={(e) => setNc({ ...nc, email: e.target.value })} /></Field>
          <Field label="Phone"><Input value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} /></Field>
          <Field label="Source"><Select value={nc.source} onChange={(e) => setNc({ ...nc, source: e.target.value as Candidate["source"] })}>{["careers_page", "referral", "linkedin", "agency", "other"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></Field>
          <Field label="Expected CTC (₹)"><Input type="number" value={nc.expectedCtc} onChange={(e) => setNc({ ...nc, expectedCtc: e.target.value })} /></Field>
        </div>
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
