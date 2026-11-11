"use client";

import * as React from "react";
import { Pin, Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePagedQuery } from "@/hooks/use-pagination";
import { DataPagination } from "@/components/shared/data-pagination";
import { usePeople } from "@/hooks/use-people";
import { formatDate } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function AnnouncementsPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ title: "", body: "", audience: "all" as "all" | "department", departmentId: "", pinned: false, requiresAck: false });
  const { data } = useLiveQuery(async () => {
    const [departments, canPost] = await Promise.all([api.organization.departments(), api.announcements.canManage()]);
    return { departments, canPost };
  });
  const { data: feed, pager } = usePagedQuery((req) => api.paged.announcements.feed(req), {}, [user?.id]);
  if (!data || !feed || !user) return <PageSkeleton variant="feed" />;
  const canPost = data.canPost;
  const isHr = user.role === "hr_admin";
  return (
    <>
      <PageHeader title="Announcements" actions={canPost && <Button onClick={() => { setV({ title: "", body: "", audience: isHr ? "all" : "department", departmentId: user.departmentId ?? "", pinned: false, requiresAck: false }); setOpen(true); }}><Plus /> Post</Button>} />
      <div className="space-y-3">
        {feed.total === 0 && <Card><EmptyState title="No announcements" /></Card>}
        {feed.items.map((a) => {
          const acked = a.acknowledgedBy.includes(user.id);
          return (
            <Card key={a.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="flex flex-wrap items-center gap-2 font-semibold">{a.pinned && <Pin className="size-4 text-primary" />}{a.title}
                    {a.audience === "department" && <Badge tone="blue">{data.departments.find((d) => d.id === a.departmentId)?.name}</Badge>}</h2>
                  <p className="text-xs text-muted-foreground">{people.name(a.authorId)} · {formatDate(a.createdAt.slice(0, 10))}</p>
                </div>
                {(a.authorId === user.id || isHr) && <ConfirmButton variant="ghost" size="icon" aria-label="Delete" title="Delete announcement?" confirmLabel="Delete" onConfirm={() => run(() => api.announcements.remove(a.id), "Deleted")}><Trash2 /></ConfirmButton>}
              </div>
              <p className="mt-3 text-sm whitespace-pre-line">{a.body}</p>
              {a.requiresAck && (
                <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-3">
                  {acked ? <Badge tone="green">You acknowledged this</Badge> : <Button size="sm" onClick={() => run(() => api.announcements.acknowledge(a.id), "Acknowledged")}>Acknowledge</Button>}
                  {(isHr || a.authorId === user.id) && <span className="text-xs text-muted-foreground">{a.acknowledgedBy.length} of {people.active.length} acknowledged</span>}
                </div>
              )}
            </Card>
          );
        })}
        {feed.total > 0 && <Card><DataPagination {...pager} label="announcements" className="border-t-0" /></Card>}
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="New announcement"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.announcements.save(v), "Posted")) setOpen(false); }}>Post</Button></>}>
        <div className="space-y-4">
          <Field label="Title"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Message"><Textarea rows={6} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Audience"><Select value={v.audience} disabled={!isHr} onChange={(e) => setV({ ...v, audience: e.target.value as "all" })}><option value="all">Everyone</option><option value="department">One department</option></Select></Field>
            {v.audience === "department" && <Field label="Department"><Select value={v.departmentId} onChange={(e) => setV({ ...v, departmentId: e.target.value })}><option value="">Choose…</option>{data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
          </div>
          <div className="flex flex-wrap gap-4">
            <Checkbox checked={v.pinned} onChange={(x) => setV({ ...v, pinned: x })} label="Pin to top" />
            <Checkbox checked={v.requiresAck} onChange={(x) => setV({ ...v, requiresAck: x })} label="Require acknowledgement" />
          </div>
        </div>
      </Dialog>
    </>
  );
}
