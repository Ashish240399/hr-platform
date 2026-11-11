"use client";

import * as React from "react";
import { Heart, Plus, Trash2 } from "lucide-react";
import { EmptyState, PageHeader, Section } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePagedQuery } from "@/hooks/use-pagination";
import { DataPagination } from "@/components/shared/data-pagination";
import { usePeople } from "@/hooks/use-people";
import type { Praise } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

const BADGES: Record<Praise["badge"], { label: string; emoji: string }> = {
  team_player: { label: "Team player", emoji: "🤝" },
  innovator: { label: "Innovator", emoji: "💡" },
  customer_hero: { label: "Customer hero", emoji: "🦸" },
  leader: { label: "Leader", emoji: "🧭" },
  go_getter: { label: "Go-getter", emoji: "🚀" },
};

export default function RecognitionPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ toId: "", badge: "team_player" as Praise["badge"], message: "" });
  const { data } = useLiveQuery(async () => ({ top: await api.recognition.leaderboard() }));
  const { data: wall, pager } = usePagedQuery((req) => api.paged.recognition.wall(req), {}, [user?.id]);
  if (!data || !wall || !user) return <PageSkeleton variant="feed" />;
  return (
    <>
      <PageHeader title="Recognition" description="Celebrate great work, publicly." actions={<Button onClick={() => { setV({ toId: "", badge: "team_player", message: "" }); setOpen(true); }}><Plus /> Give praise</Button>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {wall.total === 0 && <Card><EmptyState title="No praise yet" description="Be the first to recognise a colleague." /></Card>}
          {wall.items.map((p) => {
            const liked = p.likes.includes(user.id);
            return (
              <Card key={p.id} className="p-4">
                <div className="flex items-start gap-3">
                  <Avatar name={people.name(p.toId)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm"><b>{people.name(p.fromId)}</b> praised <b>{people.name(p.toId)}</b></p>
                    <Badge tone="amber" className="mt-1">{BADGES[p.badge].emoji} {BADGES[p.badge].label}</Badge>
                    <p className="mt-2 text-sm">{p.message}</p>
                    <div className="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
                      <button onClick={() => run(() => api.recognition.toggleLike(p.id))} className={cn("flex items-center gap-1", liked && "text-pink-500")} aria-pressed={liked}>
                        <Heart className={cn("size-4", liked && "fill-current")} /> {p.likes.length}
                      </button>
                      <span>{formatDate(p.createdAt.slice(0, 10))}</span>
                      {(p.fromId === user.id || user.role === "hr_admin") && <button className="ml-auto" aria-label="Delete" onClick={() => run(() => api.recognition.remove(p.id), "Removed")}><Trash2 className="size-4" /></button>}
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
          {wall.total > 0 && <Card><DataPagination {...pager} label="posts" className="border-t-0" /></Card>}
        </div>
        <Section title="Most appreciated">
          <ol className="divide-y">
            {data.top.length === 0 && <li className="p-4 text-sm text-muted-foreground">No praise yet</li>}
            {data.top.map((t, i) => <li key={t.userId} className="flex items-center gap-3 px-4 py-2.5 text-sm"><span className="w-4 font-semibold text-muted-foreground">{i + 1}</span><Avatar name={people.name(t.userId)} className="size-7" />{people.name(t.userId)}<span className="ml-auto font-medium">{t.count}</span></li>)}
          </ol>
        </Section>
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Give praise"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.recognition.give(v), "Praise posted")) setOpen(false); }}>Post</Button></>}>
        <div className="space-y-4">
          <Field label="Colleague"><Select value={v.toId} onChange={(e) => setV({ ...v, toId: e.target.value })}><option value="">Choose…</option>{people.active.filter((p) => p.id !== user.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(BADGES) as Praise["badge"][]).map((b) => (
              <button key={b} onClick={() => setV({ ...v, badge: b })} aria-pressed={v.badge === b} className={cn("rounded-full border px-3 py-1 text-sm", v.badge === b && "border-primary bg-accent")}>{BADGES[b].emoji} {BADGES[b].label}</button>
            ))}
          </div>
          <Field label="Message"><Textarea value={v.message} onChange={(e) => setV({ ...v, message: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}
