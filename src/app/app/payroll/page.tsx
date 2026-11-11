"use client";

import * as React from "react";
import { Lock, Play, Plus, Printer, RefreshCw, Trash2, Unlock, Wallet } from "lucide-react";
import { ConfirmButton, EmptyState, PageHeader, Section, StatCard } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { ExportButton } from "@/components/workspace/files";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { Payslip, TaxDeclaration, TaxRegime } from "@/core/domain/types";
import { formatDate, formatMonth, today } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { money } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { forDevice } from "@/config/mobile";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { PageSkeleton } from "@/components/shared/page-skeleton";

type Tab = "runs" | "mine" | "tax" | "loans" | "settlements";

/** Current financial year label, e.g. "2026-27" (April–March). */
function currentFy() {
  const t = today();
  const y = Number(t.slice(0, 4));
  const start = Number(t.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export default function PayrollPage() {
  const { user } = useApp();
  const { data: canManage } = useLiveQuery(() => api.payroll.canManage(), [user?.id]);
  const isMobile = useIsMobile();
  const [picked, setTab] = React.useState<Tab>();
  if (canManage === undefined) return <PageSkeleton variant="tabs" />;
  const tabs = forDevice("payroll", [
    ...(canManage ? [{ id: "runs" as const, label: "Payroll runs" }] : []),
    { id: "mine" as const, label: "My payslips" },
    { id: "tax" as const, label: "Tax & declarations" },
    { id: "loans" as const, label: "Loans & advances" },
    ...(canManage ? [{ id: "settlements" as const, label: "Full & final" }] : []),
  ], isMobile);
  const tab = picked && tabs.some((x) => x.id === picked) ? picked : tabs[0].id;
  return (
    <>
      <PageHeader title="Payroll" description="Salaries are calculated from CTC, loss-of-pay leave, statutory deductions, loans and approved claims." />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={tabs} /></div>
      {tab === "runs" && canManage && <Runs />}
      {tab === "mine" && <MyPay key={user?.id} />}
      {tab === "tax" && <Tax canManage={canManage} />}
      {tab === "loans" && <Loans canManage={canManage} />}
      {tab === "settlements" && canManage && <Settlements />}
    </>
  );
}

function Lines({ items, negative }: { items: { label: string; amount: number }[]; negative?: boolean }) {
  return <>{items.map((e) => <div key={e.label} className={`flex justify-between py-1 ${negative ? "text-muted-foreground" : ""}`}><span>{e.label}</span><span>{negative ? "−" : ""}{money(e.amount)}</span></div>)}</>;
}

function MyPay() {
  const [slip, setSlip] = React.useState<Payslip>();
  const { data } = useLiveQuery(async () => {
    const [structure, slips] = await Promise.all([api.payroll.structure(), api.payroll.myPayslips()]);
    return { structure, slips };
  });
  if (!data) return <PageSkeleton variant="dashboard" header={false} />;
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Section title="Monthly salary structure">
        {!data.structure ? <EmptyState title="No salary on record" description="Ask HR to add your CTC." /> : (
          <div className="p-4 text-sm">
            <Lines items={data.structure.earnings} />
            <div className="flex justify-between border-t py-1.5 font-medium"><span>Gross</span><span>{money(data.structure.gross)}</span></div>
            <Lines items={data.structure.deductions} negative />
            <div className="flex justify-between border-t py-1.5 text-base font-semibold"><span>Net pay</span><span>{money(data.structure.net)}</span></div>
            {data.structure.employerContributions.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Employer also pays: {data.structure.employerContributions.map((c) => `${c.label} ${money(c.amount)}`).join(" · ")}</p>}
            <p className="mt-1 text-xs text-muted-foreground">TDS uses the {data.structure.regime} tax regime.</p>
          </div>
        )}
      </Section>
      <Section title="Payslips" className="lg:col-span-2" actions={<ExportButton dataset="form16" params={{ financialYear: currentFy() }} label={`Tax statement ${currentFy()}`} />}>
        {data.slips.length === 0 ? <EmptyState title="No payslips yet" description="Payslips appear once payroll for a month is locked." /> : (
          <Paginated items={data.slips} label="payslips">{(pageItems) => (
            <Table head={["Month", "Payable days", "Gross", "Deductions", "Net", ""]}>
              {pageItems.map((p) => (
                <tr key={p.id}>
                  <Td className="font-medium">{formatMonth(p.month)}</Td><Td>{p.payableDays}{p.lopDays > 0 && <span className="text-xs text-danger"> ({p.lopDays} LOP)</span>}</Td>
                  <Td>{money(p.gross)}</Td><Td>{money(p.totalDeductions)}</Td><Td className="font-semibold">{money(p.net)}</Td>
                  <Td><Button size="sm" variant="outline" onClick={() => setSlip(p)}>View</Button></Td>
                </tr>
              ))}
            </Table>
          )}</Paginated>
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
          <div><p className="font-semibold">{company?.name}</p><p className="text-muted-foreground">{u?.name} · {u?.employeeCode}</p>{u?.uan && <p className="text-xs text-muted-foreground">UAN {u.uan}</p>}</div>
          <div className="text-right text-muted-foreground"><p>Payable days: {slip.payableDays}</p><p>LOP days: {slip.lopDays}</p><p>Tax regime: {slip.regime ?? "new"}</p></div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="mb-1 font-medium">Earnings</p><Lines items={slip.earnings} /><div className="mt-1 flex justify-between border-t pt-1 font-medium"><span>Gross</span><span>{money(slip.gross)}</span></div></div>
          <div><p className="mb-1 font-medium">Deductions</p><Lines items={slip.deductions} /><div className="mt-1 flex justify-between border-t pt-1 font-medium"><span>Total</span><span>{money(slip.totalDeductions)}</span></div></div>
        </div>
        <div className="flex justify-between rounded-lg bg-accent px-4 py-3 text-base font-semibold text-accent-foreground"><span>Net pay</span><span>{money(slip.net)}</span></div>
        {slip.employerContributions && slip.employerContributions.length > 0 && <p className="text-xs text-muted-foreground">Employer contributions (not deducted): {slip.employerContributions.map((c) => `${c.label} ${money(c.amount)}`).join(" · ")}</p>}
        <p className="text-xs text-muted-foreground">TDS is an estimate. Statutory rules are simplified; verify with your payroll consultant.</p>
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
  if (!data) return <PageSkeleton variant="table" header={false} />;
  const r = data.current;

  return (
    <div className="space-y-5">
      <Section title="New payroll run">
        <div className="flex flex-wrap items-end gap-2 p-4">
          <Input type="month" className="w-auto" max={today().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
          <Button onClick={async () => { const created = await run(() => api.payroll.createRun(month), "Payroll processed"); if (created) setSelected(created.id); }}><Play /> Run payroll</Button>
          <p className="text-xs text-muted-foreground">Calculates payslips for every active employee with a CTC: loss of pay, PF/ESI/PT, TDS by declared regime, loan EMIs and approved expense claims.</p>
        </div>
      </Section>
      {data.runs.length === 0 ? <EmptyState title="No payroll runs yet" /> : (
        <div className="grid gap-5 lg:grid-cols-4">
          <Section title="Runs">
            <Paginated items={data.runs} label="runs">{(pageItems) => (
              <ul className="divide-y">
                {pageItems.map((x) => (
                  <li key={x.id}>
                    <button onClick={() => setSelected(x.id)} className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-sm hover:bg-muted ${x.id === r?.id ? "bg-accent/60" : ""}`}>
                      <span className="font-medium">{formatMonth(x.month)}</span><StatusBadge status={x.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}</Paginated>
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
              <div className="flex flex-wrap gap-2">
                <ExportButton dataset="payroll_register" params={{ runId: r.id }} label="Payroll register" />
                <ExportButton dataset="bank_advice" params={{ runId: r.id }} label="Bank transfer file" />
                <ExportButton dataset="statutory" params={{ runId: r.id }} label="PF / ESI / PT" />
              </div>
              <Section title={`Payslips — ${formatMonth(r.month)}`}>
                <Paginated items={data.slips} label="payslips">{(pageItems) => (
                  <Table head={["Employee", "Days", "LOP", "Gross", "Deductions", "Net", ""]}>
                    {pageItems.map((p) => (
                      <tr key={p.id}>
                        <Td className="font-medium">{people.name(p.userId)}</Td><Td>{p.payableDays}</Td><Td className={p.lopDays ? "text-danger" : ""}>{p.lopDays}</Td>
                        <Td>{money(p.gross)}</Td><Td>{money(p.totalDeductions)}</Td><Td className="font-semibold">{money(p.net)}</Td>
                        <Td><Button size="sm" variant="ghost" onClick={() => setSlip(p)}>View</Button></Td>
                      </tr>
                    ))}
                  </Table>
                )}</Paginated>
              </Section>
            </div>
          )}
        </div>
      )}
      <PayslipDialog slip={slip} onClose={() => setSlip(undefined)} />
    </div>
  );
}

function Tax({ canManage }: { canManage: boolean }) {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const fy = currentFy();
  const { data } = useLiveQuery(async () => {
    const [comparison, declarations] = await Promise.all([api.payroll.taxComparison(), api.payroll.declarations()]);
    return { comparison, declarations };
  }, [user?.id]);
  if (!data) return <PageSkeleton variant="dashboard" header={false} />;
  const c = data.comparison;
  const declared = c?.declared;
  const others = data.declarations.filter((d) => d.userId !== user?.id);

  return (
    <div className="space-y-5">
      {c ? (
        <div className="grid gap-5 lg:grid-cols-3">
          <Section title={`Regime comparison ${fy}`}>
            <div className="space-y-3 p-4 text-sm">
              {(["new", "old"] as const).map((r) => (
                <div key={r} className={`rounded-lg border p-3 ${c.new.tax <= c.old.tax === (r === "new") ? "border-success" : ""}`}>
                  <p className="flex items-center justify-between font-medium capitalize">{r} regime {c.new.tax <= c.old.tax === (r === "new") && <Badge tone="green">Lower tax</Badge>}</p>
                  <p className="mt-1 text-muted-foreground">Taxable {money(c[r].taxable)} · Tax <b className="text-foreground">{money(c[r].tax)}</b>/yr</p>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Old regime uses your declared deductions{declared?.status !== "verified" ? " (counted once payroll verifies them)" : ""}.</p>
            </div>
          </Section>
          <DeclarationForm key={`${declared?.id ?? "new"}-${declared?.updatedAt ?? ""}`} declared={declared} />
        </div>
      ) : <EmptyState title="No salary on record" description="Tax projections appear once HR adds your CTC." />}
      {canManage && (
        <Section title="Declarations to verify" actions={<ExportButton dataset="form16" params={{ financialYear: fy }} label={`Form 16 summary ${fy}`} />}>
          {others.length === 0 ? <EmptyState title="No declarations yet" /> : (
            <Paginated items={others} label="declarations">{(pageItems) => (
              <Table head={["Employee", "Year", "Regime", "80C", "80D", "Rent", "Home loan", "Status", ""]}>
                {pageItems.map((d) => (
                  <tr key={d.id}>
                    <Td className="font-medium">{people.name(d.userId)}</Td><Td>{d.financialYear}</Td><Td className="capitalize">{d.regime}</Td>
                    <Td>{money(d.section80C)}</Td><Td>{money(d.section80D)}</Td><Td>{money(d.rentPaid)}</Td><Td>{money(d.homeLoanInterest)}</Td>
                    <Td><StatusBadge status={d.status} /></Td>
                    <Td>{d.status === "submitted" && <ApproveButtons approveLabel="Verify" onApprove={() => run(() => api.payroll.reviewDeclaration(d.id, true), "Verified")} onReject={() => run(() => api.payroll.reviewDeclaration(d.id, false, "Please resubmit with proofs"), "Sent back")} />}</Td>
                  </tr>
                ))}
              </Table>
            )}</Paginated>
          )}
        </Section>
      )}
    </div>
  );
}

function DeclarationForm({ declared }: { declared?: TaxDeclaration }) {
  const run = useAction();
  const [form, setForm] = React.useState(() => ({
    regime: (declared?.regime ?? "new") as TaxRegime,
    section80C: String(declared?.section80C ?? ""),
    section80D: String(declared?.section80D ?? ""),
    homeLoanInterest: String(declared?.homeLoanInterest ?? ""),
    rentPaid: String(declared?.rentPaid ?? ""),
    otherDeductions: String(declared?.otherDeductions ?? ""),
  }));
  const n = (v: string) => (v ? Number(v) : 0);
  return (
    <Section title="My declaration" className="lg:col-span-2" actions={declared && <StatusBadge status={declared.status} />}>
      <div className="grid gap-4 p-4 sm:grid-cols-3">
        <Field label="Tax regime"><Select value={form.regime} onChange={(e) => setForm({ ...form, regime: e.target.value as TaxRegime })}><option value="new">New regime</option><option value="old">Old regime</option></Select></Field>
        {form.regime === "old" && <>
          <Field label="80C investments (₹)" hint="PF, PPF, ELSS, LIC … max 1.5 L"><Input type="number" min={0} value={form.section80C} onChange={(e) => setForm({ ...form, section80C: e.target.value })} /></Field>
          <Field label="80D health insurance (₹)" hint="Max 25,000"><Input type="number" min={0} value={form.section80D} onChange={(e) => setForm({ ...form, section80D: e.target.value })} /></Field>
          <Field label="Rent paid per year (₹)" hint="For HRA exemption"><Input type="number" min={0} value={form.rentPaid} onChange={(e) => setForm({ ...form, rentPaid: e.target.value })} /></Field>
          <Field label="Home-loan interest (₹)" hint="Max 2 L"><Input type="number" min={0} value={form.homeLoanInterest} onChange={(e) => setForm({ ...form, homeLoanInterest: e.target.value })} /></Field>
          <Field label="Other deductions (₹)" hint="80E, 80G, NPS …"><Input type="number" min={0} value={form.otherDeductions} onChange={(e) => setForm({ ...form, otherDeductions: e.target.value })} /></Field>
        </>}
        <div className="flex items-end gap-2 sm:col-span-3">
          <Button disabled={declared?.status === "verified"} onClick={() => run(() => api.payroll.declare({ regime: form.regime, section80C: n(form.section80C), section80D: n(form.section80D), homeLoanInterest: n(form.homeLoanInterest), rentPaid: n(form.rentPaid), otherDeductions: n(form.otherDeductions) }), "Declaration submitted")}>Submit declaration</Button>
          {declared?.reviewNote && <p className="text-sm text-muted-foreground">Payroll note: {declared.reviewNote}</p>}
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-3">Keep proofs ready; payroll may ask for them before verifying. TDS for the next payroll uses your submitted regime.</p>
      </div>
    </Section>
  );
}

function Loans({ canManage }: { canManage: boolean }) {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [open, setOpen] = React.useState(false);
  const nextMonth = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
  const [v, setV] = React.useState({ kind: "advance" as "loan" | "advance", amount: "", emi: "", startMonth: nextMonth, reason: "" });
  const { data = [] } = useLiveQuery(() => api.payroll.loans(), [user?.id]);
  const mine = data.filter((l) => l.userId === user?.id);
  const others = data.filter((l) => l.userId !== user?.id);
  const table = (items: typeof data, withName: boolean) => (
    <Paginated items={items} label="loans">{(pageItems) => (
      <Table head={[...(withName ? ["Employee"] : []), "Type", "Amount", "EMI", "From", "Recovered", "Status", ""]}>
        {pageItems.map((l) => (
          <tr key={l.id}>
            {withName && <Td className="font-medium">{people.name(l.userId)}</Td>}
            <Td className="capitalize">{l.kind}</Td><Td>{money(l.amount)}</Td><Td>{money(l.emi)}/mo</Td><Td>{formatMonth(l.startMonth)}</Td>
            <Td>{money(l.recovered)}</Td><Td><StatusBadge status={l.status} /></Td>
            <Td>{withName && l.status === "requested" && canManage && <ApproveButtons onApprove={() => run(() => api.payroll.reviewLoan(l.id, true), "Approved")} onReject={() => run(() => api.payroll.reviewLoan(l.id, false), "Rejected")} />}</Td>
          </tr>
        ))}
      </Table>
    )}</Paginated>
  );
  return (
    <div className="space-y-5">
      <Section title="My loans & advances" actions={<Button size="sm" onClick={() => setOpen(true)}><Plus /> Request</Button>}>
        {mine.length === 0 ? <EmptyState title="Nothing requested" description="Salary advances and loans are recovered from your salary in monthly instalments." /> : table(mine, false)}
      </Section>
      {canManage && <Section title="All requests">{others.length === 0 ? <EmptyState title="No requests" /> : table(others, true)}</Section>}
      <Dialog open={open} onClose={() => setOpen(false)} title="Request a loan or advance"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.payroll.requestLoan({ ...v, amount: Number(v.amount), emi: Number(v.emi) }), "Request sent")) setOpen(false); }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type"><Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as "loan" })}><option value="advance">Salary advance</option><option value="loan">Loan</option></Select></Field>
          <Field label="Amount (₹)"><Input type="number" min={0} value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
          <Field label="Monthly recovery (₹)"><Input type="number" min={0} value={v.emi} onChange={(e) => setV({ ...v, emi: e.target.value })} /></Field>
          <Field label="Recovery starts"><Input type="month" min={today().slice(0, 7)} value={v.startMonth} onChange={(e) => setV({ ...v, startMonth: e.target.value })} /></Field>
          <Field label="Reason" className="sm:col-span-2"><Textarea value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

function Settlements() {
  const run = useAction();
  const { data = [] } = useLiveQuery(() => api.payroll.settlementCandidates());
  return (
    <Section title="Full & final settlements">
      <p className="px-4 pt-3 text-xs text-muted-foreground">Includes final-month salary, encashment of unused encashable leave, gratuity after 5 years, notice-period shortfall and outstanding loans. Accept the resignation in Onboarding & Exit first.</p>
      {data.length === 0 ? <EmptyState title="No exits to settle" /> : (
        <Paginated items={data} label="settlements">{(pageItems) => (
          <ul className="divide-y">
            {pageItems.map((c) => (
              <li key={c.separationId} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{c.name} <span className="font-normal text-muted-foreground">· last day {formatDate(c.lastWorkingDay)}</span></p>
                  <div className="flex flex-wrap items-center gap-2">
                    {c.settlement && <StatusBadge status={c.settlement.status} />}
                    {(!c.settlement || c.settlement.status === "draft") && <Button size="sm" variant="outline" onClick={() => run(() => api.payroll.draftSettlement(c.separationId), c.settlement ? "Recalculated" : "Settlement drafted")}><RefreshCw /> {c.settlement ? "Recalculate" : "Calculate"}</Button>}
                    {c.settlement?.status === "draft" && <ConfirmButton size="sm" title="Approve settlement?" description="The employee is notified of the amount." confirmLabel="Approve" onConfirm={() => run(() => api.payroll.approveSettlement(c.settlement!.id), "Approved")}>Approve</ConfirmButton>}
                    {c.settlement?.status === "approved" && <Button size="sm" variant="success" onClick={() => run(() => api.payroll.markSettlementPaid(c.settlement!.id), "Marked paid")}>Mark paid</Button>}
                  </div>
                </div>
                {c.settlement && (
                  <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                    {c.settlement.lines.length === 0 && <p className="text-muted-foreground">Nothing payable or recoverable.</p>}
                    {c.settlement.lines.map((l) => <div key={l.label} className="flex justify-between py-0.5"><span>{l.label}</span><span className={l.amount < 0 ? "text-danger" : ""}>{l.amount < 0 ? "−" : ""}{money(Math.abs(l.amount))}</span></div>)}
                    <div className="mt-1 flex justify-between border-t pt-1 font-semibold"><span>Net {c.settlement.net < 0 ? "recoverable" : "payable"}</span><span>{money(Math.abs(c.settlement.net))}</span></div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}</Paginated>
      )}
    </Section>
  );
}
