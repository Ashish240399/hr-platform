"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Search, Upload } from "lucide-react";
import { EmptyState, PageHeader, TempPasswordDialog } from "@/components/shared";
import { DataPagination } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form";
import { Avatar, Table, Td } from "@/components/ui/misc";
import { EmployeeDialog } from "@/components/workspace/employee-form";
import { ImportEmployeesDialog } from "@/components/workspace/import-employees";
import { ExportButton } from "@/components/workspace/files";
import { useLiveQuery } from "@/hooks/use-live-query";
import { useDebouncedValue, usePagedQuery } from "@/hooks/use-pagination";
import { ROLE_LABELS } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function EmployeesPage() {
  const { user } = useApp();
  const isMobile = useIsMobile();
  const [q, setQ] = React.useState("");
  const [dept, setDept] = React.useState("");
  const [showExited, setShowExited] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [created, setCreated] = React.useState<{ password: string; email: string }>();
  const [importing, setImporting] = React.useState(false);
  const { data } = useLiveQuery(async () => {
    const [departments, designations, seats] = await Promise.all([
      api.organization.departments(),
      api.organization.designations(),
      api.employees.seats(),
    ]);
    return { departments, designations, seats };
  });
  const search = useDebouncedValue(q);
  const { data: people, pager } = usePagedQuery(
    (req) => api.paged.employees.directory(req, showExited),
    { q: search, searchIn: ["name", "email", "employeeCode"], filter: dept ? { departmentId: dept } : undefined },
    [showExited, search, dept],
  );
  if (!data || !people) return <PageSkeleton variant="table" />;
  const isHr = user?.role === "hr_admin";
  const deptName = (id?: string) => data.departments.find((d) => d.id === id)?.name ?? "—";
  const desigName = (id?: string) => data.designations.find((d) => d.id === id)?.name ?? "—";
  const list = people.items;

  return (
    <>
      <PageHeader
        title="Employees"
        description={`${data.seats.used} of ${data.seats.limit} seats used`}
        actions={!isMobile && <>
          <ExportButton dataset="employees" label="Export" size="md" />
          {isHr && <Button variant="outline" onClick={() => setImporting(true)}><Upload /> Import CSV</Button>}
          {isHr && <Button onClick={() => setAdding(true)} disabled={data.seats.remaining === 0}><Plus /> Add employee</Button>}
        </>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1 sm:max-w-xs">
          <Search className="absolute top-3 left-3 size-4 text-muted-foreground" />
          <Input placeholder="Search name, email, ID" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        </div>
        <Select className="w-auto" value={dept} onChange={(e) => setDept(e.target.value)} aria-label="Department">
          <option value="">All departments</option>
          {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
        {isHr && !isMobile && <Button variant="outline" onClick={() => setShowExited(!showExited)}>{showExited ? "Hide" : "Show"} exited</Button>}
      </div>
      <Card className="overflow-hidden">
        {list.length === 0 ? <EmptyState title="No employees match" /> : (
          <>
            <div className="hidden md:block">
              <Table head={["Employee", "ID", "Department", "Designation", "Role", "Status"]}>
                {list.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/50">
                    <Td>
                      <Link href={`/app/employees/${p.id}`} className="flex items-center gap-3">
                        <Avatar name={p.name} photoFileId={p.photoFileId} className="size-8" />
                        <span><span className="block font-medium hover:underline">{p.name}</span><span className="block text-xs text-muted-foreground">{p.email}</span></span>
                      </Link>
                    </Td>
                    <Td className="text-muted-foreground">{p.employeeCode}</Td>
                    <Td>{deptName(p.departmentId)}</Td>
                    <Td>{desigName(p.designationId)}</Td>
                    <Td><Badge>{ROLE_LABELS[p.role]}</Badge></Td>
                    <Td><StatusBadge status={p.status} /></Td>
                  </tr>
                ))}
              </Table>
            </div>
            <ul className="divide-y md:hidden">
              {list.map((p) => (
                <li key={p.id}>
                  <Link href={`/app/employees/${p.id}`} className="flex items-center gap-3 px-4 py-3">
                    <Avatar name={p.name} photoFileId={p.photoFileId} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{p.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{desigName(p.designationId)} · {deptName(p.departmentId)}</p>
                    </div>
                    <StatusBadge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
            <DataPagination {...pager} label="employees" />
          </>
        )}
      </Card>
      {adding && <EmployeeDialog open onClose={() => setAdding(false)} onCreated={(password, email) => setCreated({ password, email })} />}
      <TempPasswordDialog password={created?.password} email={created?.email} onClose={() => setCreated(undefined)} />
      {importing && <ImportEmployeesDialog onClose={() => setImporting(false)} />}
    </>
  );
}
