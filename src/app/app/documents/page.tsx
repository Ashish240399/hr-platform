"use client";

import * as React from "react";
import { FileText, Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { CompanyDocument } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { humanize } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

export default function DocumentsPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [viewing, setViewing] = React.useState<CompanyDocument>();
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({ title: "", category: "policy" as CompanyDocument["category"], body: "", userId: "", requiresAck: false });
  const { data } = useLiveQuery(() => api.documents.documents());
  if (!data || !user) return null;
  const isHr = user.role === "hr_admin";
  const company = data.filter((d) => !d.userId);
  const personal = data.filter((d) => d.userId);
  const live = viewing && data.find((d) => d.id === viewing.id);

  const grid = (docs: CompanyDocument[]) => (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {docs.map((d) => {
        const acked = d.acknowledgedBy.includes(user.id);
        return (
          <Card key={d.id} className="flex flex-col p-4">
            <button className="flex items-start gap-3 text-left" onClick={() => setViewing(d)}>
              <FileText className="mt-0.5 size-5 shrink-0 text-primary" />
              <span className="min-w-0"><span className="block font-medium hover:underline">{d.title}</span><span className="block text-xs text-muted-foreground">{humanize(d.category)} · {formatDate(d.createdAt.slice(0, 10))}{d.userId && isHr && ` · ${people.name(d.userId)}`}</span></span>
            </button>
            <div className="mt-auto flex items-center gap-2 pt-3">
              {d.requiresAck && (acked ? <Badge tone="green">Acknowledged</Badge> : <Badge tone="amber">Needs acknowledgement</Badge>)}
              {isHr && d.requiresAck && <span className="text-xs text-muted-foreground">{d.acknowledgedBy.length} acks</span>}
              {isHr && <ConfirmButton className="ml-auto" variant="ghost" size="icon" aria-label="Delete" title={`Delete ${d.title}?`} confirmLabel="Delete" onConfirm={() => run(() => api.documents.remove(d.id), "Deleted")}><Trash2 /></ConfirmButton>}
            </div>
          </Card>
        );
      })}
    </div>
  );

  return (
    <>
      <PageHeader title="Documents" description="Policies, handbooks and your letters." actions={isHr && <Button onClick={() => { setV({ title: "", category: "policy", body: "", userId: "", requiresAck: false }); setOpen(true); }}><Plus /> Add document</Button>} />
      <h2 className="mb-2 text-sm font-semibold">Company documents</h2>
      {company.length === 0 ? <Card><EmptyState title="No company documents" /></Card> : grid(company)}
      <h2 className="mt-6 mb-2 text-sm font-semibold">{isHr ? "Employee documents" : "My documents"}</h2>
      {personal.length === 0 ? <Card><EmptyState title="No documents" /></Card> : grid(personal)}

      <Dialog open={!!live} onClose={() => setViewing(undefined)} wide title={live?.title ?? ""} description={live ? humanize(live.category) : undefined}
        footer={live?.requiresAck && !live.acknowledgedBy.includes(user.id) ? <Button onClick={() => run(() => api.documents.acknowledge(live.id), "Acknowledged")}>I have read and acknowledge this</Button> : undefined}>
        <div className="text-sm leading-relaxed whitespace-pre-line">{live?.body}</div>
      </Dialog>

      <Dialog open={open} onClose={() => setOpen(false)} wide title="Add document" description="Paste the content. File uploads arrive with storage in phase 2."
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.documents.save(v), "Document added")) setOpen(false); }}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Category"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as CompanyDocument["category"] })}>{["policy", "handbook", "letter", "form", "other"].map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select></Field>
          <Field label="Visible to"><Select value={v.userId} onChange={(e) => setV({ ...v, userId: e.target.value })}><option value="">Whole company</option>{people.active.map((p) => <option key={p.id} value={p.id}>Only {p.name}</option>)}</Select></Field>
          <Field label="Content" className="sm:col-span-2"><Textarea rows={8} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          <Checkbox checked={v.requiresAck} onChange={(x) => setV({ ...v, requiresAck: x })} label="Require acknowledgement" />
        </div>
      </Dialog>
    </>
  );
}
