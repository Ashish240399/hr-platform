"use client";

import * as React from "react";
import { EmptyState, PageHeader, Section } from "@/components/shared";
import { DataPagination } from "@/components/shared/data-pagination";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/form";
import { Table, Td } from "@/components/ui/misc";
import { ExportButton } from "@/components/workspace/files";
import { useDebouncedValue, usePagedQuery } from "@/hooks/use-pagination";
import { usePeople } from "@/hooks/use-people";
import { api } from "@/lib/api/client";

export default function AuditPage() {
  const people = usePeople();
  const [q, setQ] = React.useState("");
  const search = useDebouncedValue(q);
  const [actor, setActor] = React.useState("");
  const { data: page, pager } = usePagedQuery(
    (req) => api.paged.audit.entries(req),
    { q: search, searchIn: ["action", "details"], filter: actor ? { actorId: actor } : undefined },
    [search, actor],
    { pageSize: 20 },
  );
  const list = page?.items ?? [];
  return (
    <>
      <PageHeader title="Audit log" description="Sensitive changes: salaries, roles, approvals, payroll locks, exits." actions={<ExportButton dataset="audit" label="Export" size="md" />} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="max-w-sm" placeholder="Filter action or details" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter" />
        <Select className="w-auto" value={actor} onChange={(e) => setActor(e.target.value)} aria-label="Who">
          <option value="">Everyone</option>
          {people.all.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </div>
      <Section title={`${pager.total} entries`}>
        {list.length === 0 ? <EmptyState title="Nothing logged yet" /> : (
          <Table head={["When", "Who", "Action", "Details"]}>
            {list.map((e) => (
              <tr key={e.id}>
                <Td className="whitespace-nowrap text-muted-foreground">{new Date(e.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</Td>
                <Td>{e.actorId && people.byId.has(e.actorId) ? people.name(e.actorId) : "Platform support"}</Td>
                <Td><Badge>{e.action}</Badge></Td>
                <Td>{e.details}</Td>
              </tr>
            ))}
          </Table>
        )}
        <DataPagination {...pager} label="entries" />
      </Section>
    </>
  );
}
