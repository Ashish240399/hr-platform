"use client";

import * as React from "react";
import { Lock, Play, Printer, RefreshCw, Trash2, Unlock, Wallet } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, StatCard } from "@/components/shared";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/form";
import { Table, Tabs, Td } from "@/components/ui/misc";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Payslip } from "@/core/domain/types";
import { formatMonth, today } from "@/core/infrastructure/dates";
import { money } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

export default function PayrollPage() {
  const { user } = useApp();
  const { data: canManage } = useLiveQuery(() => api.payroll.canManage(), [user?.id]);
  const [picked, setTab] = React.useState<"runs" | "mine">();
  if (canManage === undefined) return null;
  const tab = picked ?? (canManage ? "runs" : "mine");
  return (
    <>
      <PageHeader title="Payroll" description="Salaries are calculated from CTC, loss-of-pay leave and statutory deductions." />
      {canManage && <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "runs", label: "Payroll runs" }, { id: "mine", label: "My payslips" }]} /></div>}
      {tab === "runs" && canManage ? <Runs /> : <MyPay key={user?.id} />}
    </>
  );
}

function MyPay() {
  const [slip, setSlip] = React.useState<Payslip>();
  const { data } = useLiveQuery(async () => {
    const [structure, slips] = await Promise.all([api.payroll.structure(), api.payroll.myPayslips()]);
    return { structure, slips };
  });
  if (!data) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Section title="Monthly salary structure">
        {!data.structure ? <EmptyState title="No salary on record" description="Ask HR to add your CTC." /> : (
          <div className="p-4 text-sm">
            {data.structure.earnings.map((e) => <div key={e.label} className="flex justify-between py-1"><span>{e.label}</span><span>{money(e.amount)}</span></div>)}
            <div className="flex justify-between border-t py-1.5 font-medium"><span>Gross</span><span>{money(data.structure.gross)}</span></div>
            {data.structure.deductions.map((e) => <div key={e.label} className="flex justify-between py-1 text-muted-foreground"><span>{e.label}</span><span>−{money(e.amount)}</span></div>)}
            <div className="flex justify-between border-t py-1.5 text-base font-semibold"><span>Net pay</span><span>{money(data.structure.net)}</span></div>
          </div>
        )}
      </Section>
      <Section title="Payslips" className="lg:col-span-2">
        {data.slips.length === 0 ? <EmptyState title="No payslips yet" description="Payslips appear once payroll for a month is locked." /> : (
          <Table head={["Month", "Payable days", "Gross", "Deductions", "Net", ""]}>
            {data.slips.map((p) => (
              <tr key={p.id}>
                <Td className="font-medium">{formatMonth(p.month)}</Td><Td>{p.payableDays}{p.lopDays > 0 && <span className="text-xs text-danger"> ({p.lopDays} LOP)</span>}</Td>
                <Td>{money(p.gross)}</Td><Td>{money(p.totalDeductions)}</Td><Td className="font-semibold">{money(p.net)}</Td>
                <Td><Button size="sm" variant="outline" onClick={() => setSlip(p)}>View</Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      <PayslipDialog slip={slip} onClose={() => setSlip(undefined)} />
    </div>
  );
}

function PayslipDialog({ slip, onClose }: { slip?: Payslip; onClose: () => void }) {
  const { company } = useApp();
  const people = usePeople();
  if (!slip) return null;
  const u = people.byId.get(slip.userId);
  return (
    <Dialog open onClose={onClose} title={`Payslip — ${formatMonth(slip.month)}`} footer={<Button variant="outline" onClick={() => window.print()}><Printer /> Print / save PDF</Button>}>
      <div className="space-y-4 text-sm">
        <div className="flex justify-between gap-4">
          <div><p className="font-semibold">{company?.name}</p><p className="text-muted-foreground">{u?.name} · {u?.employeeCode}</p></div>
          <div className="text-right text-muted-foreground"><p>Payable days: {slip.payableDays}</p><p>LOP days: {slip.lopDays}</p></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="mb-1 font-medium">Earnings</p>{slip.earnings.map((e) => <div key={e.label} className="flex justify-between py-0.5"><span>{e.label}</span><span>{money(e.amount)}</span></div>)}<div className="mt-1 flex justify-between border-t pt-1 font-medium"><span>Gross</span><span>{money(slip.gross)}</span></div></div>
          <div><p className="mb-1 font-medium">Deductions</p>{slip.deductions.map((e) => <div key={e.label} className="flex justify-between py-0.5"><span>{e.label}</span><span>{money(e.amount)}</span></div>)}<div className="mt-1 flex justify-between border-t pt-1 font-medium"><span>Total</span><span>{money(slip.totalDeductions)}</span></div></div>
        </div>
        <div className="flex justify-between rounded-lg bg-accent px-4 py-3 text-base font-semibold text-accent-foreground"><span>Net pay</span><span>{money(slip.net)}</span></div>
        <p className="text-xs text-muted-foreground">TDS is an estimate under the new tax regime. Statutory rules are simplified for this demo.</p>
      </div>
    </Dialog>
  );
}

function Runs() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [month, setMonth] = React.useState(today().slice(0, 7));
  const [selected, setSelected] = React.useState<string>();
  const [slip, setSlip] = React.useState<Payslip>();
  const { data } = useLiveQuery(async () => {
    const runs = await api.payroll.runs();
    const current = runs.find((r) => r.id === selected) ?? runs[0];
    return { runs, current, slips: current ? await api.payroll.runPayslips(current.id) : [] };
  }, [selected]);
  if (!data) return null;
  const r = data.current;

  return (
    <div className="space-y-5">
      <Section title="New payroll run">
        <div className="flex flex-wrap items-end gap-2 p-4">
          <Input type="month" className="w-auto" max={today().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
          <Button onClick={async () => { const created = await run(() => api.payroll.createRun(month), "Payroll processed"); if (created) setSelected(created.id); }}><Play /> Run payroll</Button>
          <p className="text-xs text-muted-foreground">Calculates payslips for every active employee with a CTC, deducting unpaid leave as loss of pay.</p>
        </div>
      </Section>
      {data.runs.length === 0 ? <EmptyState title="No payroll runs yet" /> : (
        <div className="grid gap-5 lg:grid-cols-4">
          <Section title="Runs">
            <ul className="divide-y">
              {data.runs.map((x) => (
                <li key={x.id}>
                  <button onClick={() => setSelected(x.id)} className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-muted ${x.id === r?.id ? "bg-accent/60" : ""}`}>
                    <span className="font-medium">{formatMonth(x.month)}</span><StatusBadge status={x.status} />
                  </button>
                </li>
              ))}
            </ul>
          </Section>
          {r && (
            <div className="space-y-5 lg:col-span-3">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <StatCard label="Employees" value={r.employeeCount} icon={Wallet} />
                <StatCard label="Gross" value={money(r.totalGross)} />
                <StatCard label="Deductions" value={money(r.totalDeductions)} />
                <StatCard label="Net payout" value={money(r.totalNet)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {(r.status === "draft" || r.status === "processed") && <Button variant="outline" onClick={() => run(() => api.payroll.process(r.id), "Recalculated")}><RefreshCw /> Recalculate</Button>}
                {r.status === "processed" && <ConfirmButton title={`Lock ${formatMonth(r.month)} payroll?`} description="Payslips are published to employees and can no longer change." confirmLabel="Lock & publish" onConfirm={() => run(() => api.payroll.lock(r.id), "Payroll locked and published")}><Lock /> Lock & publish</ConfirmButton>}
                {r.status === "locked" && <Button variant="success" onClick={() => run(() => api.payroll.markPaid(r.id), "Marked as paid")}>Mark as paid</Button>}
                {r.status === "locked" && user?.role === "hr_admin" && <ConfirmButton variant="outline" requireReason title="Unlock payroll" description="Unlocking lets you recalculate. The reason is recorded in the audit log." confirmLabel="Unlock" onConfirm={(reason) => run(() => api.payroll.unlock(r.id, reason), "Payroll unlocked")}><Unlock /> Unlock</ConfirmButton>}
                {(r.status === "draft" || r.status === "processed") && <ConfirmButton variant="ghost" title="Delete this run?" confirmLabel="Delete" onConfirm={async () => { const ok = await run(() => api.payroll.removeRun(r.id), "Run deleted"); if (ok) setSelected(undefined); return ok; }}><Trash2 /> Delete</ConfirmButton>}
              </div>
              <Section title={`Payslips — ${formatMonth(r.month)}`}>
                <Table head={["Employee", "Days", "LOP", "Gross", "Deductions", "Net", ""]}>
                  {data.slips.map((p) => (
                    <tr key={p.id}>
                      <Td className="font-medium">{people.name(p.userId)}</Td><Td>{p.payableDays}</Td><Td className={p.lopDays ? "text-danger" : ""}>{p.lopDays}</Td>
                      <Td>{money(p.gross)}</Td><Td>{money(p.totalDeductions)}</Td><Td className="font-semibold">{money(p.net)}</Td>
                      <Td><Button size="sm" variant="ghost" onClick={() => setSlip(p)}>View</Button></Td>
                    </tr>
                  ))}
                </Table>
              </Section>
            </div>
          )}
        </div>
      )}
      <PayslipDialog slip={slip} onClose={() => setSlip(undefined)} />
    </div>
  );
}
