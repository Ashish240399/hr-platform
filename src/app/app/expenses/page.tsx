"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { EmptyState, PageHeader, Section, StatCard, useForm } from "@/components/shared";
import { Paginated } from "@/components/shared/data-pagination";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Table, Tabs, Td } from "@/components/ui/misc";
import { ApproveButtons } from "@/components/workspace/approve-buttons";
import { ExportButton, FileLink, FileUpload } from "@/components/workspace/files";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import type { ExpenseCategory } from "@/core/domain/types";
import { formatDate, today } from "@/core/infrastructure/dates";
import { humanize, money } from "@/lib/utils";
import { api, type UploadedFile } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";
import { PageSkeleton } from "@/components/shared/page-skeleton";

const CATS: ExpenseCategory[] = ["travel", "meals", "internet", "equipment", "training", "other"];

export default function ExpensesPage() {
  const { user } = useApp();
  const people = usePeople();
  const run = useAction();
  const [tab, setTab] = React.useState<"mine" | "team">("mine");
  const [open, setOpen] = React.useState(false);
  const form = useForm({ title: "", category: "travel" as ExpenseCategory, amount: "", date: today(), description: "" });
  const [receipt, setReceipt] = React.useState<UploadedFile>();
  const { data: result } = useLiveQuery(async () => {
    const [claims, manages, policy] = await Promise.all([api.expenses.claims(), api.employees.isManagerOfAnyone(), api.expenses.policy()]);
    return { claims, manages, policy };
  }, [user?.id]);
  if (!result || !user) return <PageSkeleton variant="table" />;
  const data = result.claims;
  const isFinance = user.role === "finance" || user.role === "hr_admin";
  const isApprover = result.manages || isFinance;
  const mine = data.filter((c) => c.userId === user.id);
  const others = data.filter((c) => c.userId !== user.id);
  const sum = (xs: typeof data) => xs.reduce((s, c) => s + c.amount, 0);

  const list = tab === "mine" ? mine : others;
  return (
    <>
      <PageHeader title="Expenses" actions={<>{isApprover && <ExportButton dataset="expenses" label="Export" size="md" />}<Button onClick={() => { form.reset(); setReceipt(undefined); setOpen(true); }}><Plus /> New claim</Button></>} />
      {isApprover && <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ id: "mine", label: "My claims" }, { id: "team", label: isFinance ? "All claims" : "Team claims", count: others.filter((c) => c.awaitingMe).length }]} /></div>}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Awaiting approval" value={money(sum(list.filter((c) => c.status === "submitted")))} />
        <StatCard label="Approved, to reimburse" value={money(sum(list.filter((c) => c.status === "approved")))} />
        <StatCard label="Reimbursed" value={money(sum(list.filter((c) => c.status === "reimbursed")))} />
        <StatCard label="Claims" value={list.length} />
      </div>
      <Section title={tab === "mine" ? "My claims" : "Claims to review"}>
        {list.length === 0 ? <EmptyState title="No claims" /> : (
          <Paginated items={list} label="claims" resetKey={tab}>{(pageItems) => (
            <Table head={[...(tab === "team" ? ["Employee"] : []), "Claim", "Category", "Date", "Amount", "Status", ""]}>
              {pageItems.map((c) => (
                <tr key={c.id}>
                  {tab === "team" && <Td className="font-medium">{people.name(c.userId)}</Td>}
                  <Td>{c.title}{c.reviewNote && <p className="text-xs text-muted-foreground">{c.reviewNote}</p>}{c.receiptFileId && <FileLink id={c.receiptFileId} name="Receipt" className="text-xs" />}</Td>
                  <Td>{humanize(c.category)}</Td><Td>{formatDate(c.date, "d MMM")}</Td><Td className="font-medium">{money(c.amount)}</Td>
                  <Td><StatusBadge status={c.status} label={c.status === "submitted" && c.approval && c.approval.steps.length > 1 ? `Step ${c.approval.current + 1}/${c.approval.steps.length}` : c.paidInRunId ? "Paid in payroll" : undefined} /></Td>
                  <Td>
                    {tab === "mine" && c.status === "submitted" && <Button size="sm" variant="ghost" onClick={() => run(() => api.expenses.withdraw(c.id), "Claim withdrawn")}>Withdraw</Button>}
                    {tab === "team" && c.awaitingMe && <ApproveButtons onApprove={() => run(() => api.expenses.review(c.id, true), "Approved")} onReject={() => run(() => api.expenses.review(c.id, false), "Rejected")} />}
                    {tab === "team" && c.status === "approved" && isFinance && <Button size="sm" variant="success" onClick={() => run(() => api.expenses.reimburse(c.id), "Reimbursed")}>Reimburse</Button>}
                  </Td>
                </tr>
              ))}
            </Table>
          )}</Paginated>
        )}
      </Section>
      <Dialog open={open} onClose={() => setOpen(false)} title="New expense claim"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button onClick={async () => { if (await run(() => api.expenses.submit({ ...form.values, amount: Number(form.values.amount), receiptFileId: receipt?.id }), "Claim submitted")) setOpen(false); }}>Submit</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title" className="sm:col-span-2"><Input {...form.bind("title")} /></Field>
          <Field label="Category"><Select {...form.bind("category")}>{CATS.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select></Field>
          <Field label="Amount (₹)"><Input type="number" min={0} {...form.bind("amount")} /></Field>
          <Field label="Date"><Input type="date" max={today()} {...form.bind("date")} /></Field>
          <Field label="Details" className="sm:col-span-2"><Textarea {...form.bind("description")} /></Field>
          <Field label="Receipt" className="sm:col-span-2" hint={`Required above ₹${result.policy.receiptRequiredAbove.toLocaleString("en-IN")} · ${form.values.category} limit ₹${result.policy.limits[form.values.category].toLocaleString("en-IN")} per claim · submit within ${result.policy.submitWithinDays} days`}>
            <FileUpload purpose="receipt" value={receipt} onChange={setReceipt} label="Attach receipt" />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
