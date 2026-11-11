"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, StatCard } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Table, Td } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { ExportButton } from "@/components/workspace/files";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Asset } from "@/core/domain/types";
import { formatDate } from "@/core/infrastructure/dates";
import { humanize, money } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function AssetsPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [edit, setEdit] = React.useState<{ id?: string; name: string; type: Asset["type"]; serialNo: string; value: string }>();
  const [assigning, setAssigning] = React.useState<{ id: string; userId: string }>();
  const { data } = useLiveQuery(() => api.assets.assets(), [user?.id]);
  if (!data || !user) return <PageSkeleton variant="table" />;
  const isHr = user.role === "hr_admin";
  const count = (s: Asset["status"]) => data.filter((a) => a.status === s).length;

  return (
    <>
      <PageHeader title="Assets" description={isHr ? "Company equipment and who has it." : "Equipment assigned to you and your team."} actions={isHr && <><ExportButton dataset="assets" label="Export" size="md" /><Button onClick={() => setEdit({ name: "", type: "laptop", serialNo: "", value: "" })}><Plus /> Add asset</Button></>} />
      {isHr && (
        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Total" value={data.length} hint={money(data.reduce((s, a) => s + a.value, 0))} />
          <StatCard label="Assigned" value={count("assigned")} />
          <StatCard label="Available" value={count("available")} />
          <StatCard label="In repair" value={count("repair")} />
        </div>
      )}
      <Section title="Inventory">
        {data.length === 0 ? <EmptyState title="No assets" /> : (
          <Paginated items={data} label="assets">{(pageItems) => (
            <Table head={["Asset", "Type", "Serial", "Value", "Assigned to", "Status", ...(isHr ? [""] : [])]}>
              {pageItems.map((a) => (
                <tr key={a.id}>
                  <Td className="font-medium">{a.name}</Td><Td>{humanize(a.type)}</Td><Td className="text-muted-foreground">{a.serialNo}</Td><Td>{money(a.value)}</Td>
                  <Td>{a.assignedTo ? <>{people.name(a.assignedTo)}<span className="block text-xs text-muted-foreground">since {formatDate(a.assignedAt)}</span></> : "—"}</Td>
                  <Td><StatusBadge status={a.status} /></Td>
                  {isHr && (
                    <Td><div className="flex justify-end gap-1">
                      {a.status === "available" && <Button size="sm" variant="outline" onClick={() => setAssigning({ id: a.id, userId: "" })}>Assign</Button>}
                      {a.status === "assigned" && <Button size="sm" variant="outline" onClick={() => run(() => api.assets.returnAsset(a.id), "Returned")}>Return</Button>}
                      {a.status === "repair" && <Button size="sm" variant="outline" onClick={() => run(() => api.assets.setStatus(a.id, "available"), "Back in stock")}>Repaired</Button>}
                      {a.status === "available" && <Button size="sm" variant="ghost" onClick={() => run(() => api.assets.setStatus(a.id, "repair"), "Sent to repair")}>Repair</Button>}
                      {a.status !== "assigned" && <ConfirmButton variant="ghost" size="icon" aria-label="Delete" title={`Delete ${a.name}?`} confirmLabel="Delete" onConfirm={() => run(() => api.assets.remove(a.id), "Deleted")}><Trash2 /></ConfirmButton>}
                    </div></Td>
                  )}
                </tr>
              ))}
            </Table>
          )}</Paginated>
        )}
      </Section>
      <Dialog open={!!edit} onClose={() => setEdit(undefined)} title="Add asset"
        footer={<><Button variant="outline" onClick={() => setEdit(undefined)}>Cancel</Button><Button onClick={async () => { if (edit && await run(() => api.assets.save({ ...edit, value: Number(edit.value || 0) }, edit.id), "Asset saved")) setEdit(undefined); }}>Save</Button></>}>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Type"><Select value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as Asset["type"] })}>{["laptop", "monitor", "phone", "id_card", "furniture", "other"].map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select></Field>
            <Field label="Serial number"><Input value={edit.serialNo} onChange={(e) => setEdit({ ...edit, serialNo: e.target.value })} /></Field>
            <Field label="Value (₹)"><Input type="number" min={0} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>
          </div>
        )}
      </Dialog>
      <Dialog open={!!assigning} onClose={() => setAssigning(undefined)} title="Assign asset"
        footer={<><Button variant="outline" onClick={() => setAssigning(undefined)}>Cancel</Button><Button disabled={!assigning?.userId} onClick={async () => { if (assigning && await run(() => api.assets.assign(assigning.id, assigning.userId), "Assigned")) setAssigning(undefined); }}>Assign</Button></>}>
        <Field label="Employee"><Select value={assigning?.userId ?? ""} onChange={(e) => setAssigning((a) => a && { ...a, userId: e.target.value })}><option value="">Choose…</option>{people.active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      </Dialog>
    </>
  );
}
