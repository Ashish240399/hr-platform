"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import { Briefcase, CheckCircle2, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { BRAND } from "@/config/brand";
import { FILE_RULES } from "@/core/services/files";
import type { PublicJob } from "@/core/services/careers";
import { formatDate } from "@/core/infrastructure/dates";
import { apiClient, type PublicJobsPayload } from "@/lib/api/client";
import { errorMessage, humanize } from "@/lib/utils";

export default function CareersPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = React.useState<PublicJobsPayload>();
  const [error, setError] = React.useState("");
  const [applying, setApplying] = React.useState<PublicJob>();

  React.useEffect(() => {
    apiClient.publicJobs(slug).then(setData, (e: unknown) => setError(errorMessage(e)));
  }, [slug]);

  if (error) return <div className="flex min-h-dvh items-center justify-center p-6 text-sm text-muted-foreground">{error}</div>;
  if (!data) return <div className="flex min-h-dvh items-center justify-center"><div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Loading" /></div>;

  return (
    <div className="min-h-dvh">
      <header className="border-b bg-card">
        <div className="mx-auto max-w-4xl px-4 py-10">
          <p className="text-sm font-medium text-primary">Careers</p>
          <h1 className="mt-1 text-3xl font-semibold">Work at {data.company.name}</h1>
          <p className="mt-2 text-muted-foreground">{data.company.industry} · {data.company.country} · {data.jobs.length} open role{data.jobs.length === 1 ? "" : "s"}</p>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-3 px-4 py-8">
        {data.jobs.length === 0 && <Card className="p-8 text-center text-sm text-muted-foreground">No open roles right now. Check back soon.</Card>}
        {data.jobs.map((j) => (
          <Card key={j.id} className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold">{j.title}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  {j.department && <span className="inline-flex items-center gap-1"><Briefcase className="size-4" />{j.department}</span>}
                  {j.location && <span className="inline-flex items-center gap-1"><MapPin className="size-4" />{j.location}</span>}
                  <Badge>{humanize(j.employmentType)}</Badge>
                  <span>Posted {formatDate(j.postedAt)}</span>
                </p>
              </div>
              <Button onClick={() => setApplying(j)}>Apply</Button>
            </div>
            {j.description && <p className="mt-3 text-sm whitespace-pre-line">{j.description}</p>}
          </Card>
        ))}
      </main>
      <footer className="pb-8 text-center text-xs text-muted-foreground">Powered by {BRAND.name}</footer>
      {applying && <ApplyDialog slug={slug} job={applying} company={data.company.name} onClose={() => setApplying(undefined)} />}
    </div>
  );
}

function ApplyDialog({ slug, job, company, onClose }: { slug: string; job: PublicJob; company: string; onClose: () => void }) {
  const [v, setV] = React.useState({ name: "", email: "", phone: "", coverNote: "", website: "" });
  const [resume, setResume] = React.useState<File>();
  const [state, setState] = React.useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = React.useState("");
  const rule = FILE_RULES.resume;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal aria-label={`Apply for ${job.title}`}>
      <Card className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-b-none p-6 sm:rounded-b-xl">
        {state === "done" ? (
          <div className="space-y-3 text-center">
            <CheckCircle2 className="mx-auto size-10 text-success" />
            <h2 className="text-lg font-semibold">Application sent</h2>
            <p className="text-sm text-muted-foreground">Thank you for applying to {company}. We emailed you a confirmation.</p>
            <Button onClick={onClose}>Close</Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={async (e) => {
              e.preventDefault();
              setError("");
              if (resume && resume.size > rule.maxBytes) return setError(`Resume too large (${rule.label})`);
              setState("busy");
              try {
                await apiClient.applyForJob({ slug, jobId: job.id, ...v }, resume);
                setState("done");
              } catch (err) {
                setError(errorMessage(err));
                setState("idle");
              }
            }}
          >
            <div><h2 className="text-lg font-semibold">Apply for {job.title}</h2><p className="text-sm text-muted-foreground">{company}</p></div>
            <Field label="Full name"><Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
            <Field label="Email"><Input type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
            <Field label="Phone"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
            <Field label="Resume" hint={rule.label}><input type="file" accept={rule.types.join(",")} onChange={(e) => setResume(e.target.files?.[0])} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-medium" /></Field>
            <Field label="Why are you a good fit? (optional)"><Textarea value={v.coverNote} onChange={(e) => setV({ ...v, coverNote: e.target.value })} /></Field>
            {/* Honeypot for bots: hidden from people and assistive tech. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" value={v.website} onChange={(e) => setV({ ...v, website: e.target.value })} />
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Submit application"}</Button></div>
          </form>
        )}
      </Card>
    </div>
  );
}
