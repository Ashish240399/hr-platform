"use client";

import Link from "next/link";
import { Building2, IndianRupee, Users, Zap } from "lucide-react";
import { BarList, PageHeader, Section, StatCard } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { StatusBadge } from "@/components/ui/badge";
import { Table, Td } from "@/components/ui/misc";
import { useLiveQuery } from "@/hooks/use-live-query";
import { ModuleCatalog } from "@/core/modules/catalog";
import { money } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function PlatformOverview() {
  const { data } = useLiveQuery(() => api.platform.overview());
  if (!data) return <PageSkeleton variant="dashboard" />;
  return (
    <>
      <PageHeader title="Platform overview" description="All companies, plans and module adoption." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Companies" value={data.total} hint={`${data.active} active · ${data.trial} trial · ${data.suspended} suspended`} icon={Building2} />
        <StatCard label="Employees managed" value={data.employees} icon={Users} tone="#0ea5e9" />
        <StatCard label="Monthly recurring revenue" value={money(data.mrr)} hint="Active companies × plan price" icon={IndianRupee} tone="#10b981" />
        <StatCard label="Avg. modules / company" value={data.total ? (data.companies.reduce((s, c) => s + c.modules.length, 0) / data.total).toFixed(1) : 0} icon={Zap} tone="#f59e0b" />
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Section title="Companies" className="lg:col-span-2" actions={<Link href="/platform/companies" className="text-sm text-primary">Manage</Link>}>
          <Paginated items={data.companies} label="companies">{(pageItems) => (
            <Table head={["Company", "Plan", "Status", "Employees", "MRR"]}>
              {pageItems.map((m) => (
                <tr key={m.company.id} className="hover:bg-muted/50">
                  <Td><Link href={`/platform/companies/${m.company.id}`} className="font-medium hover:underline">{m.company.name}</Link></Td>
                  <Td>{m.plan?.name}</Td>
                  <Td><StatusBadge status={m.company.status} /></Td>
                  <Td>{m.employees} / {m.seatLimit}</Td>
                  <Td>{money(m.mrr)}</Td>
                </tr>
              ))}
            </Table>
          )}</Paginated>
        </Section>
        <Section title="Module adoption">
          <div className="p-4">
            <BarList data={data.usage.filter((u) => !ModuleCatalog.get(u.id).core).map((u) => ({ label: ModuleCatalog.get(u.id).name, value: u.companies })).sort((a, b) => b.value - a.value)} />
          </div>
        </Section>
      </div>
    </>
  );
}
