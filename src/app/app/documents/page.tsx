"use client";

import * as React from "react";
import { FilePen, FileText, Pencil, Plus, Signature, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Table, Tabs, Td } from "@/components/ui/misc";
import { FileLink, FileUpload } from "@/components/workspace/files";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { CompanyDocument, LetterTemplate } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { api, type UploadedFile } from "@/lib/api/client";
import { humanize } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { forDevice } from "@/config/mobile";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageSkeleton } from "@/components/shared/page-skeleton";

const PLACEHOLDERS = ["name", "employeeCode", "designation", "department", "location", "joiningDate", "lastWorkingDay", "annualCtc", "manager", "company", "today", "probationEndsAt"];
type TemplateForm = Pick<LetterTemplate, "name" | "kind" | "body" | "requiresSignature">;

export default function DocumentsPage() {
  const { user } = useApp();
  const isMobile = useIsMobile();
  const people = usePeople();
  const run = useAction();
  const isHr = user?.role === "hr_admin";
  // Writing documents and letter templates is web-only; phones read, acknowledge and sign.
  const canAuthor = isHr && !isMobile;
  const [picked, setTab] = React.useState<"docs" | "templates">("docs");
  const [viewing, setViewing] = React.useState<CompanyDocument>();
  const [open, setOpen] = React.useState(false);
  const [signName, setSignName] = React.useState("");
  const [file, setFile] = React.useState<UploadedFile>();
  const [v, setV] = React.useState({ title: "", category: "policy" as CompanyDocument["category"], body: "", userId: "", requiresAck: false, requiresSignature: false });
  const [tpl, setTpl] = React.useState<{ id?: string; v: TemplateForm }>();
  const [generate, setGenerate] = React.useState<{ templateId: string; userId: string }>();
  const { data } = useLiveQuery(async () => {
    const [documents, templates] = await Promise.all([api.documents.documents(), isHr ? api.documents.templates() : []]);
    return { documents, templates };
  }, [isHr]);
  const { data: preview } = useLiveQuery(
    () => (generate?.templateId && generate.userId ? api.documents.previewLetter(generate.templateId, generate.userId) : Promise.resolve(undefined)),
    [generate?.templateId, generate?.userId],
  );
  if (!data || !user) return <PageSkeleton variant="table" />;
  const docs = data.documents;
  const company = docs.filter((d) => !d.userId);
  const personal = docs.filter((d) => d.userId);
  const live = viewing && docs.find((d) => d.id === viewing.id);
  const signed = (d: CompanyDocument) => d.signatures?.some((s) => s.userId === user.id);

  const grid = (list: CompanyDocument[]) => (
    <Paginated items={list} label="documents" variant="card">{(pageItems) => (
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {pageItems.map((d) => {
          const acked = d.acknowledgedBy.includes(user.id);
          return (
            <Card key={d.id} className="flex flex-col p-4">
              <button className="flex items-start gap-3 text-left" onClick={() => { setViewing(d); setSignName(""); }}>
                <FileText className="mt-0.5 size-5 shrink-0 text-primary" />
                <span className="min-w-0"><span className="block font-medium hover:underline">{d.title}</span><span className="block text-xs text-muted-foreground">{humanize(d.category)} · {formatDate(d.createdAt.slice(0, 10))}{d.userId && isHr && ` · ${people.name(d.userId)}`}</span></span>
              </button>
              <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                {d.requiresSignature && (d.signatures?.length ? <Badge tone="green">Signed</Badge> : <Badge tone="amber">Awaiting signature</Badge>)}
                {!d.requiresSignature && d.requiresAck && (acked ? <Badge tone="green">Acknowledged</Badge> : <Badge tone="amber">Needs acknowledgement</Badge>)}
                {d.fileId && <Badge>Attachment</Badge>}
                {isHr && d.requiresAck && !d.userId && <span className="text-xs text-muted-foreground">{d.acknowledgedBy.length} acks</span>}
                {isHr && <ConfirmButton className="ml-auto" variant="ghost" size="icon" aria-label="Delete" title={`Delete ${d.title}?`} confirmLabel="Delete" onConfirm={() => run(() => api.documents.remove(d.id), "Deleted")}><Trash2 /></ConfirmButton>}
              </div>
            </Card>
          );
        })}
      </div>
    )}</Paginated>
  );

  const tab = canAuthor ? picked : "docs";
  return (
    <>
      <PageHeader title="Documents" description="Policies, handbooks and your letters." actions={canAuthor && <>
        <Button variant="outline" onClick={() => setGenerate({ templateId: data.templates[0]?.id ?? "", userId: "" })}><FilePen /> Generate letter</Button>
        <Button onClick={() => { setV({ title: "", category: "policy", body: "", userId: "", requiresAck: false, requiresSignature: false }); setFile(undefined); setOpen(true); }}><Plus /> Add document</Button>
      </>} />
      {canAuthor && <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={forDevice("documents", [{ id: "docs" as const, label: "Documents" }, { id: "templates" as const, label: "Letter templates" }], isMobile)} /></div>}

      {tab === "docs" && <>
        <h2 className="mb-2 text-sm font-semibold">Company documents</h2>
        {company.length === 0 ? <Card><EmptyState title="No company documents" /></Card> : grid(company)}
        <h2 className="mt-6 mb-2 text-sm font-semibold">{isHr ? "Employee documents" : "My documents"}</h2>
        {personal.length === 0 ? <Card><EmptyState title="No documents" /></Card> : grid(personal)}
      </>}

      {tab === "templates" && isHr && (
        <Section title="Letter templates" actions={<Button size="sm" onClick={() => setTpl({ v: { name: "", kind: "custom", body: "Dear {{name}},\n\n", requiresSignature: false } })}><Plus /> New template</Button>}>
          <Paginated items={data.templates} label="templates">{(pageItems) => (
            <Table head={["Template", "Kind", "Signature", ""]}>
              {pageItems.map((t) => (
                <tr key={t.id}>
                  <Td className="font-medium">{t.name} {"builtIn" in t && t.builtIn && <Badge>Built-in</Badge>}</Td>
                  <Td>{humanize(t.kind)}</Td><Td>{t.requiresSignature ? "Required" : "—"}</Td>
                  <Td><div className="flex justify-end gap-1">
                    <Button size="sm" variant="outline" onClick={() => setGenerate({ templateId: t.id, userId: "" })}>Use</Button>
                    <Button variant="ghost" size="icon" aria-label="Edit" onClick={() => setTpl({ id: t.id, v: { name: t.name, kind: t.kind, body: t.body, requiresSignature: t.requiresSignature } })}><Pencil /></Button>
                    {!("builtIn" in t && t.builtIn) && <ConfirmButton variant="ghost" size="icon" aria-label="Delete" title={`Delete ${t.name}?`} confirmLabel="Delete" onConfirm={() => run(() => api.documents.removeTemplate(t.id), "Deleted")}><Trash2 /></ConfirmButton>}
                  </div></Td>
                </tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
      )}

      <Dialog open={!!live} onClose={() => setViewing(undefined)} wide title={live?.title ?? ""} description={live ? humanize(live.category) : undefined}
        footer={live && live.userId === user.id && live.requiresSignature && !signed(live) ? (
          <div className="flex w-full flex-wrap items-end gap-2">
            <Field label={`Type your full name (${user.name}) to sign`} className="min-w-56 flex-1"><Input value={signName} onChange={(e) => setSignName(e.target.value)} /></Field>
            <Button disabled={!signName.trim()} onClick={() => run(() => api.documents.sign(live.id, signName), "Signed")}><Signature /> Sign</Button>
          </div>
        ) : live?.requiresAck && !live.requiresSignature && !live.acknowledgedBy.includes(user.id) ? <Button onClick={() => run(() => api.documents.acknowledge(live.id), "Acknowledged")}>I have read and acknowledge this</Button> : undefined}>
        {live && (
          <div className="space-y-4">
            {live.fileId && <FileLink id={live.fileId} name="Open attached file" />}
            {live.body && <div className="text-sm leading-relaxed whitespace-pre-line">{live.body}</div>}
            {live.signatures && live.signatures.length > 0 && (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                {live.signatures.map((s) => <p key={s.userId}>Signed electronically by <b>{s.name}</b> on {new Date(s.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>)}
              </div>
            )}
          </div>
        )}
      </Dialog>

      <Dialog open={open} onClose={() => setOpen(false)} wide title="Add document" description="Write the content, attach a file, or both."
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.documents.save({ ...v, fileId: file?.id }), "Document added")) setOpen(false); }}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Category"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as CompanyDocument["category"] })}>{["policy", "handbook", "letter", "form", "other"].map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select></Field>
          <Field label="Visible to"><Select value={v.userId} onChange={(e) => setV({ ...v, userId: e.target.value, requiresSignature: e.target.value ? v.requiresSignature : false })}><option value="">Whole company</option>{people.active.map((p) => <option key={p.id} value={p.id}>Only {p.name}</option>)}</Select></Field>
          <Field label="Attachment" className="sm:col-span-2"><FileUpload purpose="document" subjectUserId={v.userId || undefined} value={file} onChange={setFile} /></Field>
          <Field label="Content" className="sm:col-span-2"><Textarea rows={8} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
          <Checkbox checked={v.requiresAck} onChange={(x) => setV({ ...v, requiresAck: x })} label="Require acknowledgement" />
          {v.userId && <Checkbox checked={v.requiresSignature} onChange={(x) => setV({ ...v, requiresSignature: x })} label="Require e-signature" />}
        </div>
      </Dialog>

      <Dialog open={!!tpl} onClose={() => setTpl(undefined)} wide title={tpl?.id && !tpl.id.startsWith("builtin:") ? "Edit template" : "New template"}
        description={tpl?.id?.startsWith("builtin:") ? "Saving creates your own copy that replaces the built-in one." : undefined}
        footer={<><Button variant="outline" onClick={() => setTpl(undefined)}>Cancel</Button><Button onClick={async () => { if (tpl && (await run(() => api.documents.saveTemplate(tpl.v, tpl.id), "Template saved"))) setTpl(undefined); }}>Save</Button></>}>
        {tpl && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={tpl.v.name} onChange={(e) => setTpl({ ...tpl, v: { ...tpl.v, name: e.target.value } })} /></Field>
            <Field label="Kind"><Select value={tpl.v.kind} onChange={(e) => setTpl({ ...tpl, v: { ...tpl.v, kind: e.target.value as TemplateForm["kind"] } })}>{["offer", "appointment", "confirmation", "experience", "relieving", "custom"].map((k) => <option key={k} value={k}>{humanize(k)}</option>)}</Select></Field>
            <Field label="Letter" className="sm:col-span-2" hint={`Placeholders: ${PLACEHOLDERS.map((p) => `{{${p}}}`).join(" ")}`}><Textarea rows={12} value={tpl.v.body} onChange={(e) => setTpl({ ...tpl, v: { ...tpl.v, body: e.target.value } })} /></Field>
            <Checkbox checked={tpl.v.requiresSignature} onChange={(x) => setTpl({ ...tpl, v: { ...tpl.v, requiresSignature: x } })} label="Employee must e-sign" />
          </div>
        )}
      </Dialog>

      <Dialog open={!!generate} onClose={() => setGenerate(undefined)} wide title="Generate letter" description="The letter is shared with the employee as a personal document."
        footer={<><Button variant="outline" onClick={() => setGenerate(undefined)}>Cancel</Button><Button disabled={!generate?.templateId || !generate.userId} onClick={async () => { if (generate && (await run(() => api.documents.generateLetter(generate.templateId, generate.userId), "Letter shared"))) setGenerate(undefined); }}>Share with employee</Button></>}>
        {generate && (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Template"><Select value={generate.templateId} onChange={(e) => setGenerate({ ...generate, templateId: e.target.value })}>{data.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
              <Field label="Employee"><Select value={generate.userId} onChange={(e) => setGenerate({ ...generate, userId: e.target.value })}><option value="">Choose…</option>{people.all.map((p) => <option key={p.id} value={p.id}>{p.name}{p.status === "exited" ? " (exited)" : ""}</option>)}</Select></Field>
            </div>
            {preview && <div className="max-h-80 overflow-y-auto rounded-lg border bg-muted/30 p-4 text-sm whitespace-pre-line">{preview.body}</div>}
          </div>
        )}
      </Dialog>
    </>
  );
}
