"use client";

import { TrendingDown, UserMinus, UserPlus, Users } from "lucide-react";
import { BarList, ColumnChart, ErrorState, PageHeader, Section, StatCard } from "@/components/shared";
import { useLiveQuery } from "@/hooks/use-live-query";
import { compactMoney, money } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

export default function AnalyticsPage() {
  const { canAccess } = useApp();
  const { data, error } = useLiveQuery(() => api.analytics.report());
  if (error) return <ErrorState message={error} />;
  if (!data) return <PageSkeleton variant="dashboard" />;
  return (
    <>
      <PageHeader title="HR analytics" description="Sections appear for the modules your plan includes." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Headcount" value={data.headcount} icon={Users} />
        <StatCard label="Joiners this year" value={data.joinersThisYear} icon={UserPlus} tone="#10b981" />
        <StatCard label="Exits this year" value={data.exitsThisYear} icon={UserMinus} tone="#ef4444" />
        <StatCard label="Attrition" value={`${data.attrition}%`} icon={TrendingDown} tone="#f59e0b" />
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Headcount by department"><div className="p-4"><BarList data={data.headcountByDept} /></div></Section>
        <Section title="Employment type"><div className="p-4"><BarList data={data.byType} color="#0ea5e9" /></div></Section>
        {canAccess("attendance") && <Section title="People present — last 14 days"><div className="p-4"><ColumnChart data={data.attendanceTrend} /></div></Section>}
        {canAccess("leave") && <Section title="Leave days taken this year"><div className="p-4"><BarList data={data.leaveByType} color="#f59e0b" /></div></Section>}
        {canAccess("payroll") && <Section title="Payroll cost (gross)"><div className="p-4"><ColumnChart data={data.payrollCost} format={(n) => compactMoney(n)} /></div></Section>}
        {canAccess("expenses") && <Section title="Approved expenses by category"><div className="p-4"><BarList data={data.expenseByCategory} format={(n) => money(n)} color="#f97316" /></div></Section>}
        {canAccess("recruitment") && <Section title="Hiring funnel"><div className="p-4"><BarList data={data.hiringFunnel} color="#3b82f6" /></div></Section>}
      </div>
    </>
  );
}
