"use client";

import * as React from "react";
import { Plus, Send, Trash2 } from "lucide-react";
import { EmptyState, PageHeader, Section, StatCard, useForm } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { useAction } from "@/hooks/use-action";
import { ExportButton } from "@/components/workspace/files";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Project } from "@/core/domain/types";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function TimesheetsPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<"mine" | "approvals" | "projects">("mine");
  const [logging, setLogging] = React.useState(false);
  const [project, setProject] = React.useState<{ id?: string; v: Pick<Project, "name" | "code" | "client" | "status" | "memberIds" | "billable"> }>();
  const t = today();
  const form = useForm({ projectId: "", date: t, hours: "8", note: "" });
  const canManage = user?.role === "hr_admin" || user?.role === "manager";
  const { data } = useLiveQuery(async () => {
    const [projects, entries] = await Promise.all([api.timesheets.projects(), api.timesheets.entries()]);
    return { projects, entries };
  }, [user?.id]);
  if (!data || !user) return <PageSkeleton variant="table" />;
  const pName = (id: string) => data.projects.find((p) => p.id === id)?.name ?? "—";
  const mine = data.entries.filter((e) => e.userId === user.id);
  const team = data.entries.filter((e) => e.userId !== user.id && e.status !== "draft");
  const pending = team.filter((e) => e.status === "submitted");
  const week = mine.filter((e) => e.date > shiftDays(t, -7)).reduce((s, e) => s + e.hours, 0);
  const drafts = mine.filter((e) => e.status === "draft" || e.status === "rejected").length;
  const myProjects = data.projects.filter((p) => p.memberIds.includes(user.id) && p.status === "active");

  return (
    <>
      <PageHeader title="Projects & timesheets" actions={<>
        {canManage && <ExportButton dataset="timesheets" params={{ from: shiftDays(t, -30), to: t }} label="Export 30 days" size="md" />}
        <Button variant="outline" disabled={!drafts} onClick={() => run(() => api.timesheets.submit(), "Timesheet submitted")}><Send /> Submit {drafts || ""}</Button>
        <Button onClick={() => { form.reset({ projectId: myProjects[0]?.id ?? "", date: t, hours: "8", note: "" }); setLogging(true); }}><Plus /> Log time</Button>
      </>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "mine", label: "My time" }, ...(canManage ? [{ id: "approvals" as const, label: "Approvals", count: pending.length }, { id: "projects" as const, label: "Projects" }] : [])]} /></div>

      {tab === "mine" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <StatCard label="Last 7 days" value={`${week} h`} />
            <StatCard label="Drafts to submit" value={drafts} />
            <StatCard label="My projects" value={myProjects.length} />
          </div>
          <Section title="Entries">
            {mine.length === 0 ? <EmptyState title="No time logged" /> : (
              <Paginated items={mine} label="entries">{(pageItems) => (
                <Table head={["Date", "Project", "Hours", "Note", "Status", ""]}>
                  {pageItems.map((e) => (
                    <tr key={e.id}>
                      <Td>{formatDate(e.date, "EEE d MMM")}</Td><Td>{pName(e.projectId)}</Td><Td>{e.hours}</Td><Td className="text-muted-foreground">{e.note}</Td><Td><StatusBadge status={e.status} /></Td>
                      <Td>{(e.status === "draft" || e.status === "rejected") && <Button variant="ghost" size="icon" aria-label="Delete" onClick={() => run(() => api.timesheets.removeEntry(e.id), "Deleted")}><Trash2 /></Button>}</Td>
                    </tr>
                  ))}
                </Table>
              )}</Paginated>
            )}
          </Section>
        </div>
      )}

      {tab === "approvals" && (
        <Section title="Submitted by your team">
          {team.length === 0 ? <EmptyState title="Nothing submitted" /> : (
            <Paginated items={team} label="entries">{(pageItems) => (
              <Table head={["Employee", "Date", "Project", "Hours", "Status / action"]}>
                {pageItems.map((e) => (
                  <tr key={e.id}>
                    <Td>{people.name(e.userId)}</Td><Td>{formatDate(e.date, "d MMM")}</Td><Td>{pName(e.projectId)}</Td><Td>{e.hours}</Td>
                    <Td>{e.status === "submitted" ? <ApproveButtons onApprove={() => run(() => api.timesheets.review(e.id, true), "Approved")} onReject={() => run(() => api.timesheets.review(e.id, false), "Rejected")} /> : <StatusBadge status={e.status} />}</Td>
                  </tr>
                ))}
              </Table>
            )}</Paginated>
          )}
        </Section>
      )}

      {tab === "projects" && (
        <div className="space-y-3">
          <div className="flex justify-end"><Button size="sm" onClick={() => setProject({ v: { name: "", code: "", client: "Internal", status: "active", memberIds: [], billable: true } })}><Plus /> New project</Button></div>
          <Paginated items={data.projects} label="projects" variant="card">{(pageItems) => (
            <div className="grid gap-3 md:grid-cols-2">
              {pageItems.map((p) => {
                const hours = data.entries.filter((e) => e.projectId === p.id && e.status === "approved").reduce((s, e) => s + e.hours, 0);
                return (
                  <Card key={p.id} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div><p className="font-semibold">{p.name} <span className="text-xs font-normal text-muted-foreground">{p.code}</span></p><p className="text-xs text-muted-foreground">{p.client}</p></div>
                      <StatusBadge status={p.status} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs"><Badge>{p.memberIds.length} members</Badge><Badge tone="green">{hours} approved h</Badge>{p.billable && <Badge tone="violet">Billable</Badge>}</div>
                    <Button size="sm" variant="outline" className="mt-3" onClick={() => setProject({ id: p.id, v: { name: p.name, code: p.code, client: p.client, status: p.status, memberIds: p.memberIds, billable: p.billable } })}>Edit</Button>
                  </Card>
                );
              })}
            </div>
          )}</Paginated>
        </div>
      )}

      <Dialog open={logging} onClose={() => setLogging(false)} title="Log time"
        footer={<><Button variant="outline" onClick={() => setLogging(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.timesheets.log({ ...form.values, hours: Number(form.values.hours) }), "Time logged")) setLogging(false); }}>Save</Button></>}>
        {myProjects.length === 0 ? <p className="text-sm text-muted-foreground">You are not a member of any active project.</p> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Project" className="sm:col-span-2"><Select {...form.bind("projectId")}>{myProjects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Date"><Input type="date" max={t} {...form.bind("date")} /></Field>
            <Field label="Hours"><Input type="number" min={0.5} max={24} step={0.5} {...form.bind("hours")} /></Field>
            <Field label="Note" className="sm:col-span-2"><Input {...form.bind("note")} /></Field>
          </div>
        )}
      </Dialog>

      <Dialog open={!!project} onClose={() => setProject(undefined)} wide title={project?.id ? "Edit project" : "New project"}
        footer={<><Button variant="outline" onClick={() => setProject(undefined)}>Cancel</Button><Button onClick={async () => { if (project && await run(() => api.timesheets.saveProject(project.v, project.id), "Project saved")) setProject(undefined); }}>Save</Button></>}>
        {project && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={project.v.name} onChange={(e) => setProject({ ...project, v: { ...project.v, name: e.target.value } })} /></Field>
            <Field label="Code"><Input value={project.v.code} onChange={(e) => setProject({ ...project, v: { ...project.v, code: e.target.value } })} /></Field>
            <Field label="Client"><Input value={project.v.client} onChange={(e) => setProject({ ...project, v: { ...project.v, client: e.target.value } })} /></Field>
            <Field label="Status"><Select value={project.v.status} onChange={(e) => setProject({ ...project, v: { ...project.v, status: e.target.value as Project["status"] } })}><option value="active">Active</option><option value="on_hold">On hold</option><option value="completed">Completed</option></Select></Field>
            <Checkbox checked={project.v.billable} onChange={(v) => setProject({ ...project, v: { ...project.v, billable: v } })} label="Billable" />
            <div className="sm:col-span-2">
              <p className="mb-2 text-sm font-medium">Members</p>
              <div className="grid max-h-56 gap-1.5 overflow-y-auto rounded-lg border p-3 sm:grid-cols-2">
                {people.active.map((u) => <Checkbox key={u.id} checked={project.v.memberIds.includes(u.id)} onChange={(v) => setProject({ ...project, v: { ...project.v, memberIds: v ? [...project.v.memberIds, u.id] : project.v.memberIds.filter((x) => x !== u.id) } })} label={u.name} />)}
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
