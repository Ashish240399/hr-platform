"use client";

import * as React from "react";
import { Plus, Send } from "lucide-react";
import { EmptyState, PageHeader, Section } from "@/components/shared";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Avatar, Tabs } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { ExportButton } from "@/components/workspace/files";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePagedQuery } from "@/hooks/use-pagination";
import { DataPagination } from "@/components/shared/data-pagination";
import { usePeople } from "@/hooks/use-people";
import type { Ticket } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { humanize } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function HelpdeskPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [filter, setFilter] = React.useState<"open" | "all">("open");
  const [selected, setSelected] = React.useState<string>();
  const [raising, setRaising] = React.useState(false);
  const [v, setV] = React.useState({ category: "hr" as Ticket["category"], subject: "", description: "", priority: "medium" as Ticket["priority"] });
  const [comment, setComment] = React.useState("");
  const { data: result } = useLiveQuery(async () => {
    const [isAgent, open] = await Promise.all([
      api.helpdesk.canManage(),
      api.paged.helpdesk.tickets({ pageSize: 1, filter: { status: "open" } }),
    ]);
    return { isAgent, openCount: open.total };
  }, [user?.id]);
  const { data: page, pager } = usePagedQuery(
    (req) => api.paged.helpdesk.tickets(req),
    { filter: filter === "open" ? { status: ["open", "in_progress"] } : undefined },
    [user?.id, filter],
  );
  const { data: selectedPage } = useLiveQuery(
    async () => (selected ? api.paged.helpdesk.tickets({ pageSize: 1, filter: { id: selected } }) : undefined),
    [selected],
  );
  if (!result || !page || !user) return <PageSkeleton variant="table" />;
  const isAgent = result.isAgent;
  const list = page.items;
  const t = selected ? selectedPage?.items[0] : undefined;
  const agents = people.active.filter((p) => p.role === "hr_admin" || p.role === "finance");

  return (
    <>
      <PageHeader title="Helpdesk" description={isAgent ? "Queue of HR, IT and payroll tickets." : "Ask HR, IT or payroll for help."} actions={<>{isAgent && <ExportButton dataset="helpdesk" label="Export" size="md" />}<Button onClick={() => { setV({ category: "hr", subject: "", description: "", priority: "medium" }); setRaising(true); }}><Plus /> Raise ticket</Button></>} />
      <div className="mb-4"><Tabs value={filter} onChange={setFilter} tabs={[{ id: "open", label: "Open", count: result.openCount }, { id: "all", label: "All" }]} /></div>
      <Section title={`${pager.total} tickets`}>
        {list.length === 0 ? <EmptyState title="No tickets" /> : (
          <ul className="divide-y">
            {list.map((x) => (
              <li key={x.id}>
                <button onClick={() => setSelected(x.id)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-muted">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{x.subject}</p>
                    <p className="text-xs text-muted-foreground">{people.name(x.raisedBy)} · {humanize(x.category)} · {formatDate(x.createdAt.slice(0, 10))}{x.assigneeId && ` · assigned to ${people.name(x.assigneeId)}`}</p>
                  </div>
                  <Badge tone={x.priority === "urgent" ? "red" : x.priority === "high" ? "amber" : "gray"}>{x.priority}</Badge>
                  <StatusBadge status={x.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <DataPagination {...pager} label="tickets" />
      </Section>

      <Dialog open={!!t} onClose={() => setSelected(undefined)} wide title={t?.subject ?? ""} description={t ? `${people.name(t.raisedBy)} · ${humanize(t.category)}` : undefined}>
        {t && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {isAgent ? (
                <>
                  <Select className="h-9 w-auto" value={t.status} aria-label="Status" onChange={(e) => run(() => api.helpdesk.update(t.id, { status: e.target.value as Ticket["status"] }), "Updated")}>{["open", "in_progress", "resolved", "closed"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select>
                  <Select className="h-9 w-auto" value={t.priority} aria-label="Priority" onChange={(e) => run(() => api.helpdesk.update(t.id, { priority: e.target.value as Ticket["priority"] }), "Updated")}>{["low", "medium", "high", "urgent"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select>
                  <Select className="h-9 w-auto" value={t.assigneeId ?? ""} aria-label="Assignee" onChange={(e) => run(() => api.helpdesk.update(t.id, { assigneeId: e.target.value }), "Assigned")}><option value="">Unassigned</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
                </>
              ) : (
                <>
                  <StatusBadge status={t.status} />
                  {t.status !== "closed" ? <Button size="sm" variant="outline" onClick={() => run(() => api.helpdesk.update(t.id, { status: "closed" }), "Ticket closed")}>Close ticket</Button>
                    : <Button size="sm" variant="outline" onClick={() => run(() => api.helpdesk.update(t.id, { status: "open" }), "Reopened")}>Reopen</Button>}
                </>
              )}
            </div>
            <p className="rounded-lg bg-muted p-3 text-sm whitespace-pre-line">{t.description}</p>
            <ul className="space-y-3">
              {t.comments.map((c, i) => (
                <li key={i} className="flex gap-3">
                  <Avatar name={people.name(c.authorId)} className="size-7" />
                  <div className="text-sm"><p className="font-medium">{people.name(c.authorId)} <span className="text-xs font-normal text-muted-foreground">{formatDate(c.at.slice(0, 10))}</span></p><p className="whitespace-pre-line">{c.body}</p></div>
                </li>
              ))}
            </ul>
            {t.status !== "closed" && (
              <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.helpdesk.comment(t.id, comment))) setComment(""); }}>
                <Input placeholder="Write a reply…" value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Reply" />
                <Button type="submit" size="icon" aria-label="Send"><Send /></Button>
              </form>
            )}
          </div>
        )}
      </Dialog>

      <Dialog open={raising} onClose={() => setRaising(false)} title="Raise a ticket"
        footer={<><Button variant="outline" onClick={() => setRaising(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.helpdesk.raise(v), "Ticket raised")) setRaising(false); }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as Ticket["category"] })}>{["hr", "it", "payroll", "facilities", "other"].map((c) => <option key={c} value={c}>{c === "hr" || c === "it" ? c.toUpperCase() : humanize(c)}</option>)}</Select></Field>
          <Field label="Priority"><Select value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value as Ticket["priority"] })}>{["low", "medium", "high", "urgent"].map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select></Field>
          <Field label="Subject" className="sm:col-span-2"><Input value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}
