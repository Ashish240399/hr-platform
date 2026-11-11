"use client";

import * as React from "react";
import { EmptyState, PageHeader, Section } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/form";
import { Table, Td } from "@/components/ui/misc";
import { ExportButton } from "@/components/workspace/files";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import { api } from "@/lib/api/client";

export default function AuditPage() {
  const people = usePeople();
  const [q, setQ] = React.useState("");
  const { data = [] } = useLiveQuery(() => api.audit.entries());
  const list = data.filter((e) => `${e.action} ${e.details} ${people.name(e.actorId)}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title="Audit log" description="Sensitive changes: salaries, roles, approvals, payroll locks, exits." actions={<ExportButton dataset="audit" label="Export" size="md" />} />
      <Input className="mb-4 max-w-sm" placeholder="Filter" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter" />
      <Section title={`${list.length} entries`}>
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
      </Section>
    </>
  );
}
