import { z } from "zod";
import { conflict, forbidden, validation } from "../domain/errors";
import type { ExpenseClaim, Payslip, PayslipLine, PayrollRun, User } from "../domain/types";
import { daysInMonth, today } from "../infrastructure/dates";
import { nowIso } from "../infrastructure/ids";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const round = (n: number) => Math.round(n);

/** Estimated annual income tax (India, new regime slabs). Illustrative only. */
export function estimateAnnualTax(annualGross: number): number {
  const taxable = Math.max(0, annualGross - 75_000);
  if (taxable <= 1_200_000) return 0; // rebate
  const slabs: [number, number][] = [
    [400_000, 0], [800_000, 0.05], [1_200_000, 0.1], [1_600_000, 0.15], [2_000_000, 0.2], [2_400_000, 0.25], [Infinity, 0.3],
  ];
  let tax = 0;
  let lower = 0;
  for (const [upper, rate] of slabs) {
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }
  return round(tax * 1.04); // cess
}

export interface SalaryBreakdown {
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  gross: number;
  totalDeductions: number;
  net: number;
}

/**
 * Pure salary calculation from annual CTC.
 * Basic 40% of CTC, HRA 50% of basic, rest special allowance; prorated by
 * payable days. Deductions: PF 12% of basic (capped ₹1,800), professional
 * tax ₹200, estimated TDS.
 */
export function computeSalary(annualCtc: number, payableDays: number, totalDays: number): SalaryBreakdown {
  const factor = totalDays > 0 ? Math.max(0, Math.min(1, payableDays / totalDays)) : 0;
  const monthly = annualCtc / 12;
  const basic = round(monthly * 0.4 * factor);
  const hra = round(basic * 0.5);
  const special = Math.max(0, round(monthly * factor) - basic - hra);
  const gross = basic + hra + special;
  const pf = Math.min(1800, round(basic * 0.12));
  const pt = gross > 15_000 ? 200 : 0;
  const tds = round((estimateAnnualTax(annualCtc) / 12) * factor);
  const deductions: PayslipLine[] = [
    { label: "Provident Fund", amount: pf },
    { label: "Professional Tax", amount: pt },
    { label: "TDS (estimated)", amount: tds },
  ].filter((d) => d.amount > 0);
  const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
  return {
    earnings: [
      { label: "Basic", amount: basic },
      { label: "House Rent Allowance", amount: hra },
      { label: "Special Allowance", amount: special },
    ],
    deductions,
    gross,
    totalDeductions,
    net: gross - totalDeductions,
  };
}

export class PayrollService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "payroll");
  }

  private requirePayrollAdmin(): User {
    const a = this.guard();
    if (a.role !== "hr_admin" && a.role !== "finance") throw forbidden("Payroll admins only");
    return a;
  }

  canManage() {
    const a = this.ctx.actor();
    return a?.role === "hr_admin" || a?.role === "finance";
  }

  runs(): PayrollRun[] {
    this.requirePayrollAdmin();
    return this.list("payrollRuns").sort((a, b) => b.month.localeCompare(a.month));
  }

  run(id: string): PayrollRun {
    this.requirePayrollAdmin();
    return this.get("payrollRuns", id);
  }

  runPayslips(runId: string): Payslip[] {
    this.requirePayrollAdmin();
    return this.list("payslips", { runId });
  }

  /** Own payslips, only once the run is locked or paid. */
  myPayslips(): Payslip[] {
    const actor = this.guard();
    const published = new Set(
      this.list("payrollRuns").filter((r) => r.status === "locked" || r.status === "paid").map((r) => r.id),
    );
    return this.list("payslips", { userId: actor.id })
      .filter((p) => published.has(p.runId))
      .sort((a, b) => b.month.localeCompare(a.month));
  }

  /** Salary structure preview for the caller (or anyone, for payroll admins). */
  structure(userId?: string): SalaryBreakdown | undefined {
    const actor = this.guard();
    const id = userId ?? actor.id;
    if (id !== actor.id) this.requirePayrollAdmin();
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId() || !user.annualCtc) return undefined;
    return computeSalary(user.annualCtc, 30, 30);
  }

  /** Loss-of-pay days: approved unpaid leave that falls in the month. */
  private lopDays(userId: string, month: string): number {
    const unpaid = new Set(this.list("leaveTypes").filter((t) => !t.paid).map((t) => t.id));
    const days = new Set(daysInMonth(month));
    let total = 0;
    for (const r of this.list("leaveRequests", { userId, status: "approved" })) {
      if (!unpaid.has(r.leaveTypeId)) continue;
      if (r.halfDay) {
        if (days.has(r.from)) total += 0.5;
        continue;
      }
      const { workWeek } = this.ctx.company()!.settings;
      for (let d = r.from; d <= r.to; d = nextDay(d)) {
        if (days.has(d) && workWeek.includes(new Date(`${d}T00:00:00`).getDay())) total += 1;
      }
    }
    return total;
  }

  createRun(month: string): PayrollRun {
    const actor = this.requirePayrollAdmin();
    parse(z.string().regex(/^\d{4}-\d{2}$/, "Use yyyy-MM"), month);
    if (month > today().slice(0, 7)) throw validation("You cannot run payroll for a future month");
    if (this.list("payrollRuns", { month }).length) throw conflict("A payroll run already exists for this month");
    const run = this.insert("payrollRuns", {
      month, status: "draft", employeeCount: 0, totalGross: 0, totalDeductions: 0, totalNet: 0, processedBy: actor.id,
    });
    return this.process(run.id);
  }

  /** (Re)calculates payslips. Allowed until the run is locked. */
  process(runId: string): PayrollRun {
    const actor = this.requirePayrollAdmin();
    const run = this.get("payrollRuns", runId);
    if (run.status === "locked" || run.status === "paid") throw conflict("This run is locked. Unlock it to recalculate.");
    this.ctx.repo("payslips").deleteWhere({ runId, companyId: this.ctx.companyId() });
    const total = daysInMonth(run.month).length;
    const monthEnd = `${run.month}-31`;
    const eligible = this.access
      .companyUsers()
      .filter((u) => u.annualCtc && u.status !== "disabled" && u.status !== "exited" && (!u.joiningDate || u.joiningDate <= monthEnd));
    let gross = 0, ded = 0, net = 0;
    for (const u of eligible) {
      const joinedMidMonth = u.joiningDate && u.joiningDate.startsWith(run.month) ? Number(u.joiningDate.slice(8)) - 1 : 0;
      const lop = this.lopDays(u.id, run.month);
      const payable = Math.max(0, total - lop - joinedMidMonth);
      const calc = computeSalary(u.annualCtc!, payable, total);
      this.ctx.repo("payslips").create({
        companyId: this.ctx.companyId(), runId, userId: u.id, month: run.month, payableDays: payable, lopDays: lop, ...calc,
      });
      gross += calc.gross; ded += calc.totalDeductions; net += calc.net;
    }
    this.ctx.emit("payslips", "create");
    return this.patch("payrollRuns", runId, {
      status: "processed", employeeCount: eligible.length, totalGross: gross, totalDeductions: ded, totalNet: net, processedBy: actor.id,
    });
  }

  /** Publish and lock: payslips become visible to employees and can no longer change. */
  lock(runId: string): PayrollRun {
    const actor = this.requirePayrollAdmin();
    const run = this.ctx.repo("payrollRuns").updateIf(runId, { status: "processed", companyId: this.ctx.companyId() }, {
      status: "locked", lockedBy: actor.id, lockedAt: nowIso(),
    });
    if (!run) throw conflict("Only a processed run can be locked");
    this.ctx.emit("payrollRuns", "update", runId);
    this.audit("payroll.lock", "payrollRuns", `Locked payroll for ${run.month}`, runId);
    for (const p of this.list("payslips", { runId })) this.notify(p.userId, "Payslip available", `Your payslip for ${run.month} is ready`, "/app/payroll");
    return run;
  }

  unlock(runId: string, reason: string): PayrollRun {
    const actor = this.guard();
    if (actor.role !== "hr_admin") throw forbidden("Only an HR admin can unlock payroll");
    if (reason.trim().length < 5) throw validation("A reason is required to unlock payroll");
    const run = this.ctx.repo("payrollRuns").updateIf(runId, { status: "locked", companyId: this.ctx.companyId() }, { status: "processed", lockedBy: undefined, lockedAt: undefined });
    if (!run) throw conflict("Only a locked, unpaid run can be unlocked");
    this.ctx.emit("payrollRuns", "update", runId);
    this.audit("payroll.unlock", "payrollRuns", `Unlocked ${run.month}: ${reason.trim()}`, runId);
    return run;
  }

  markPaid(runId: string): PayrollRun {
    this.requirePayrollAdmin();
    const run = this.ctx.repo("payrollRuns").updateIf(runId, { status: "locked", companyId: this.ctx.companyId() }, { status: "paid", paidAt: nowIso() });
    if (!run) throw conflict("Lock the run before marking it paid");
    this.ctx.emit("payrollRuns", "update", runId);
    this.audit("payroll.paid", "payrollRuns", `Marked ${run.month} as paid`, runId);
    return run;
  }

  removeRun(runId: string) {
    this.requirePayrollAdmin();
    const run = this.get("payrollRuns", runId);
    if (run.status === "locked" || run.status === "paid") throw conflict("A locked run cannot be deleted");
    this.ctx.repo("payslips").deleteWhere({ runId, companyId: this.ctx.companyId() });
    this.destroy("payrollRuns", runId);
  }
}

function nextDay(d: string): string {
  const dt = new Date(`${d}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

const expenseSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(80),
  category: z.enum(["travel", "meals", "internet", "equipment", "training", "other"]),
  amount: z.number().gt(0, "Enter an amount").max(10_000_000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  description: z.string().trim().max(400).default(""),
});

export class ExpenseService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "expenses");
  }

  /** Finance and HR see every claim; managers their team's; others their own. */
  claims(): ExpenseClaim[] {
    const actor = this.guard();
    const all = this.list("expenses").sort((a, b) => b.date.localeCompare(a.date));
    return this.access.isFinance(actor) ? all : this.access.scope(all, actor);
  }

  submit(input: z.input<typeof expenseSchema>): ExpenseClaim {
    const actor = this.guard();
    const data = parse(expenseSchema, input);
    if (data.date > today()) throw validation("The expense date is in the future");
    const claim = this.insert("expenses", { ...data, userId: actor.id, status: "submitted", approverId: actor.managerId });
    if (actor.managerId) this.notify(actor.managerId, "Expense claim", `${actor.name} claimed ${data.amount} for ${data.title}`, "/app/expenses");
    return claim;
  }

  review(id: string, approve: boolean, note?: string): ExpenseClaim {
    const actor = this.guard();
    const claim = this.get("expenses", id);
    if (claim.status !== "submitted") throw conflict("This claim was already reviewed");
    if (!this.access.canApproveFor(claim.userId, actor)) throw forbidden();
    const updated = this.patch("expenses", id, { status: approve ? "approved" : "rejected", reviewedBy: actor.id, reviewNote: note });
    this.notify(claim.userId, `Expense ${updated.status}`, `"${claim.title}" was ${updated.status}`, "/app/expenses");
    this.audit("expense.review", "expenses", `${updated.status} "${claim.title}" (${claim.amount})`, id);
    return updated;
  }

  reimburse(id: string): ExpenseClaim {
    const actor = this.guard();
    if (!this.access.isFinance(actor)) throw forbidden("Finance only");
    this.get("expenses", id);
    const updated = this.ctx.repo("expenses").updateIf(id, { status: "approved" }, { status: "reimbursed", reimbursedAt: nowIso() });
    if (!updated) throw conflict("Only approved claims can be reimbursed");
    this.ctx.emit("expenses", "update", id);
    this.notify(updated.userId, "Expense reimbursed", `"${updated.title}" has been reimbursed`, "/app/expenses");
    this.audit("expense.reimburse", "expenses", `Reimbursed "${updated.title}" (${updated.amount})`, id);
    return updated;
  }

  withdraw(id: string) {
    const actor = this.guard();
    const claim = this.get("expenses", id);
    if (claim.userId !== actor.id) throw forbidden();
    if (claim.status !== "submitted") throw conflict("Only a pending claim can be withdrawn");
    this.destroy("expenses", id);
  }
}
