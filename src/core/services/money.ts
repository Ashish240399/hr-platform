import { z } from "zod";
import { conflict, forbidden, notFound, validation } from "../domain/errors";
import type { ExpenseClaim, Loan, Payslip, PayslipLine, PayrollRun, Settlement, TaxDeclaration, TaxRegime, User } from "../domain/types";
import { daysBetween, daysInMonth, today } from "../infrastructure/dates";
import { nowIso } from "../infrastructure/ids";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const round = (n: number) => Math.round(n);

/* ======================================================================== */
/* Tax                                                                      */
/* ======================================================================== */

export interface TaxInputs {
  regime: TaxRegime;
  section80C?: number;
  section80D?: number;
  homeLoanInterest?: number;
  rentPaid?: number;
  otherDeductions?: number;
}

export interface TaxComputation {
  regime: TaxRegime;
  gross: number;
  standardDeduction: number;
  hraExemption: number;
  deductions: number;
  taxable: number;
  tax: number;
}

function slabTax(taxable: number, slabs: [number, number][]): number {
  let tax = 0;
  let lower = 0;
  for (const [upper, rate] of slabs) {
    if (taxable > lower) tax += (Math.min(taxable, upper) - lower) * rate;
    lower = upper;
  }
  return tax;
}

/**
 * Annual income tax (India, FY 2025-26 rules, simplified). New regime:
 * ₹75k standard deduction, rebate up to ₹12L taxable. Old regime: ₹50k
 * standard deduction, HRA exemption, 80C (₹1.5L), 80D (₹25k), home-loan
 * interest (₹2L), rebate up to ₹5L. 4% cess. Illustrative only.
 */
export function computeTax(annualGross: number, inputs: TaxInputs = { regime: "new" }, annualBasic = annualGross * 0.4): TaxComputation {
  if (inputs.regime === "old") {
    const annualHra = annualBasic * 0.5;
    const rent = inputs.rentPaid ?? 0;
    const hraExemption = rent > 0 ? round(Math.max(0, Math.min(annualHra, rent - 0.1 * annualBasic, 0.4 * annualBasic))) : 0;
    const deductions =
      Math.min(inputs.section80C ?? 0, 150_000) +
      Math.min(inputs.section80D ?? 0, 25_000) +
      Math.min(inputs.homeLoanInterest ?? 0, 200_000) +
      Math.min(inputs.otherDeductions ?? 0, 200_000);
    const taxable = Math.max(0, annualGross - 50_000 - hraExemption - deductions);
    const tax = taxable <= 500_000 ? 0 : round(slabTax(taxable, [[250_000, 0], [500_000, 0.05], [1_000_000, 0.2], [Infinity, 0.3]]) * 1.04);
    return { regime: "old", gross: annualGross, standardDeduction: 50_000, hraExemption, deductions, taxable, tax };
  }
  const taxable = Math.max(0, annualGross - 75_000);
  const tax =
    taxable <= 1_200_000
      ? 0
      : round(slabTax(taxable, [[400_000, 0], [800_000, 0.05], [1_200_000, 0.1], [1_600_000, 0.15], [2_000_000, 0.2], [2_400_000, 0.25], [Infinity, 0.3]]) * 1.04);
  return { regime: "new", gross: annualGross, standardDeduction: 75_000, hraExemption: 0, deductions: 0, taxable, tax };
}

/** Estimated annual income tax under the new regime. */
export function estimateAnnualTax(annualGross: number): number {
  return computeTax(annualGross).tax;
}

/* ======================================================================== */
/* Salary                                                                   */
/* ======================================================================== */

export interface SalaryBreakdown {
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  employerContributions: PayslipLine[];
  gross: number;
  totalDeductions: number;
  net: number;
  regime: TaxRegime;
}

export const ESI_WAGE_LIMIT = 21_000;

/**
 * Pure salary calculation from annual CTC.
 * Basic 40% of CTC, HRA 50% of basic, rest special allowance; prorated by
 * payable days. Deductions: PF 12% of basic (capped ₹1,800), ESI 0.75% when
 * monthly gross ≤ ₹21,000, professional tax ₹200, TDS from the declared
 * regime. Employer PF (12%, capped) and ESI (3.25%) are shown separately.
 */
export function computeSalary(annualCtc: number, payableDays: number, totalDays: number, tax: TaxInputs = { regime: "new" }): SalaryBreakdown {
  const factor = totalDays > 0 ? Math.max(0, Math.min(1, payableDays / totalDays)) : 0;
  const monthly = annualCtc / 12;
  const basic = round(monthly * 0.4 * factor);
  const hra = round(basic * 0.5);
  const special = Math.max(0, round(monthly * factor) - basic - hra);
  const gross = basic + hra + special;
  const pf = Math.min(1800, round(basic * 0.12));
  const esiApplies = monthly <= ESI_WAGE_LIMIT;
  const esi = esiApplies ? Math.ceil(gross * 0.0075) : 0;
  const pt = gross > 15_000 ? 200 : 0;
  const tds = round((computeTax(annualCtc, tax, annualCtc * 0.4).tax / 12) * factor);
  const deductions: PayslipLine[] = [
    { label: "Provident Fund", amount: pf },
    { label: "ESI", amount: esi },
    { label: "Professional Tax", amount: pt },
    { label: `TDS (${tax.regime} regime)`, amount: tds },
  ].filter((d) => d.amount > 0);
  const totalDeductions = deductions.reduce((s, d) => s + d.amount, 0);
  return {
    earnings: [
      { label: "Basic", amount: basic },
      { label: "House Rent Allowance", amount: hra },
      { label: "Special Allowance", amount: special },
    ],
    deductions,
    employerContributions: [
      { label: "Employer PF", amount: pf },
      { label: "Employer ESI", amount: esiApplies ? Math.ceil(gross * 0.0325) : 0 },
    ].filter((d) => d.amount > 0),
    gross,
    totalDeductions,
    net: gross - totalDeductions,
    regime: tax.regime,
  };
}

/** Financial year (April–March) for a date or month, e.g. "2026-27". */
export function financialYear(dateOrMonth: string): string {
  const y = Number(dateOrMonth.slice(0, 4));
  const m = Number(dateOrMonth.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

const declarationSchema = z.object({
  regime: z.enum(["new", "old"]),
  section80C: z.number().min(0).max(10_000_000).default(0),
  section80D: z.number().min(0).max(10_000_000).default(0),
  homeLoanInterest: z.number().min(0).max(10_000_000).default(0),
  rentPaid: z.number().min(0).max(100_000_000).default(0),
  otherDeductions: z.number().min(0).max(10_000_000).default(0),
});

const loanSchema = z.object({
  kind: z.enum(["loan", "advance"]),
  amount: z.number().gt(0, "Enter an amount").max(10_000_000),
  emi: z.number().gt(0, "Enter the monthly recovery"),
  startMonth: z.string().regex(/^\d{4}-\d{2}$/, "Use yyyy-MM"),
  reason: z.string().trim().min(5, "Add a reason").max(300),
});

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

  private user(id: string): User {
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId()) throw notFound("Employee");
    return user;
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
    const published = new Set(this.publishedRunIds());
    return this.list("payslips", { userId: actor.id })
      .filter((p) => published.has(p.runId))
      .sort((a, b) => b.month.localeCompare(a.month));
  }

  private publishedRunIds(): string[] {
    return this.list("payrollRuns").filter((r) => r.status === "locked" || r.status === "paid").map((r) => r.id);
  }

  /** The verified (or submitted) declaration that drives TDS for a month. */
  private taxInputs(userId: string, month: string): TaxInputs {
    const d = this.list("taxDeclarations", { userId, financialYear: financialYear(month) })[0];
    if (!d || d.status === "rejected") return { regime: "new" };
    // Submitted declarations drive TDS; only verified ones count for old-regime deductions.
    if (d.regime === "old" && d.status !== "verified") return { regime: "old" };
    return d;
  }

  /** Salary structure preview for the caller (or anyone, for payroll admins). */
  structure(userId?: string): SalaryBreakdown | undefined {
    const actor = this.guard();
    const id = userId ?? actor.id;
    if (id !== actor.id) this.requirePayrollAdmin();
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId() || !user.annualCtc) return undefined;
    return computeSalary(user.annualCtc, 30, 30, this.taxInputs(id, today().slice(0, 7)));
  }

  /** Tax projection for the caller under both regimes, to help choose. */
  taxComparison(): { new: TaxComputation; old: TaxComputation; declared?: TaxDeclaration } | undefined {
    const actor = this.guard();
    if (!actor.annualCtc) return undefined;
    const declared = this.list("taxDeclarations", { userId: actor.id, financialYear: financialYear(today()) })[0];
    const inputs = declared ?? { regime: "old" as const };
    return {
      new: computeTax(actor.annualCtc, { regime: "new" }),
      old: computeTax(actor.annualCtc, { ...inputs, regime: "old" }, actor.annualCtc * 0.4),
      declared,
    };
  }

  /** Loss-of-pay days: approved unpaid leave that falls in the month. */
  private lopDays(userId: string, month: string): number {
    const unpaid = new Set(this.list("leaveTypes").filter((t) => !t.paid).map((t) => t.id));
    const days = new Set(daysInMonth(month));
    const { workWeek } = this.ctx.company()!.settings;
    let total = 0;
    for (const r of this.list("leaveRequests", { userId, status: "approved" })) {
      if (!unpaid.has(r.leaveTypeId)) continue;
      if (r.halfDay) {
        if (days.has(r.from)) total += 0.5;
        continue;
      }
      for (let d = r.from; d <= r.to; d = nextDay(d)) {
        if (days.has(d) && workWeek.includes(new Date(`${d}T00:00:00`).getDay())) total += 1;
      }
    }
    return total;
  }

  /** EMI recovered so far for a loan, from published payslips (excluding `runId`). */
  private recovered(loanId: string, excludeRunId?: string): number {
    const published = new Set(this.publishedRunIds());
    return this.list("payslips")
      .filter((p) => p.runId !== excludeRunId && published.has(p.runId))
      .flatMap((p) => p.loanDeductions ?? [])
      .filter((l) => l.loanId === loanId)
      .reduce((s, l) => s + l.amount, 0);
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

  /**
   * (Re)calculates payslips. Allowed until the run is locked. Includes loan
   * EMIs and approved expense claims that have not been reimbursed yet.
   */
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
    const loans = this.list("loans", { status: "approved" }).filter((l) => l.startMonth <= run.month);
    const claimsInOtherRuns = new Set(this.list("payslips").filter((p) => p.runId !== runId).flatMap((p) => p.reimbursementIds ?? []));
    const claims = this.list("expenses", { status: "approved" }).filter((c) => c.date <= monthEnd && !claimsInOtherRuns.has(c.id));
    let gross = 0, ded = 0, net = 0;
    for (const u of eligible) {
      const joinedMidMonth = u.joiningDate && u.joiningDate.startsWith(run.month) ? Number(u.joiningDate.slice(8)) - 1 : 0;
      const lop = this.lopDays(u.id, run.month);
      const payable = Math.max(0, total - lop - joinedMidMonth);
      const calc = computeSalary(u.annualCtc!, payable, total, this.taxInputs(u.id, run.month));

      const loanDeductions = loans
        .filter((l) => l.userId === u.id)
        .map((l) => ({ loanId: l.id, amount: Math.min(l.emi, Math.max(0, l.amount - this.recovered(l.id, runId))) }))
        .filter((l) => l.amount > 0);
      const myClaims = claims.filter((c) => c.userId === u.id);
      const reimbursement = myClaims.reduce((s, c) => s + c.amount, 0);
      const earnings = reimbursement ? [...calc.earnings, { label: "Expense reimbursement", amount: reimbursement }] : calc.earnings;
      const deductions = [
        ...calc.deductions,
        ...loanDeductions.map((l) => ({ label: `${loans.find((x) => x.id === l.loanId)!.kind === "advance" ? "Salary advance" : "Loan"} EMI`, amount: l.amount })),
      ];
      const slipGross = calc.gross + reimbursement;
      const slipDed = deductions.reduce((s, d) => s + d.amount, 0);
      this.ctx.repo("payslips").create({
        companyId: this.ctx.companyId(), runId, userId: u.id, month: run.month, payableDays: payable, lopDays: lop,
        earnings, deductions, employerContributions: calc.employerContributions, regime: calc.regime,
        gross: slipGross, totalDeductions: slipDed, net: slipGross - slipDed,
        loanDeductions, reimbursementIds: myClaims.map((c) => c.id),
      });
      gross += slipGross; ded += slipDed; net += slipGross - slipDed;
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
    this.closeRepaidLoans();
    return run;
  }

  private closeRepaidLoans() {
    for (const l of this.list("loans", { status: "approved" })) if (this.recovered(l.id) >= l.amount) this.patch("loans", l.id, { status: "closed" });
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

  /** Marks the run paid; expense claims included in it become reimbursed. */
  markPaid(runId: string): PayrollRun {
    this.requirePayrollAdmin();
    const run = this.ctx.repo("payrollRuns").updateIf(runId, { status: "locked", companyId: this.ctx.companyId() }, { status: "paid", paidAt: nowIso() });
    if (!run) throw conflict("Lock the run before marking it paid");
    this.ctx.emit("payrollRuns", "update", runId);
    for (const p of this.list("payslips", { runId }))
      for (const claimId of p.reimbursementIds ?? [])
        this.ctx.repo("expenses").updateIf(claimId, { status: "approved" }, { status: "reimbursed", reimbursedAt: nowIso(), paidInRunId: runId });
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

  /* Tax declarations ------------------------------------------------------- */

  declarations(): TaxDeclaration[] {
    const actor = this.guard();
    const all = this.list("taxDeclarations").sort((a, b) => b.financialYear.localeCompare(a.financialYear));
    return this.canManage() ? all : all.filter((d) => d.userId === actor.id);
  }

  /** Saves (and submits) the caller's declaration for the current financial year. */
  declare(input: z.input<typeof declarationSchema>): TaxDeclaration {
    const actor = this.guard();
    const data = parse(declarationSchema, input);
    const fy = financialYear(today());
    const existing = this.list("taxDeclarations", { userId: actor.id, financialYear: fy })[0];
    if (existing?.status === "verified") throw conflict("Your declaration is verified. Ask payroll to reopen it.");
    const saved = existing
      ? this.patch("taxDeclarations", existing.id, { ...data, status: "submitted", reviewNote: undefined })
      : this.insert("taxDeclarations", { ...data, userId: actor.id, financialYear: fy, status: "submitted" });
    this.notifyMany(this.access.companyUsers().filter((u) => u.role === "finance" || u.role === "hr_admin").map((u) => u.id), "Tax declaration", `${actor.name} submitted a ${data.regime}-regime declaration for ${fy}`, "/app/payroll");
    return saved;
  }

  reviewDeclaration(id: string, verify: boolean, note?: string): TaxDeclaration {
    const actor = this.requirePayrollAdmin();
    const d = this.get("taxDeclarations", id);
    if (d.userId === actor.id) throw forbidden("Someone else must verify your declaration");
    const updated = this.patch("taxDeclarations", id, { status: verify ? "verified" : "rejected", reviewedBy: actor.id, reviewNote: note });
    this.notify(d.userId, `Tax declaration ${updated.status}`, note ? `Note: ${note}` : `Your ${d.financialYear} declaration was ${updated.status}`, "/app/payroll");
    return updated;
  }

  /* Loans & advances ------------------------------------------------------- */

  loans(): (Loan & { recovered: number })[] {
    const actor = this.guard();
    const all = this.list("loans").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return (this.canManage() ? all : all.filter((l) => l.userId === actor.id)).map((l) => ({ ...l, recovered: this.recovered(l.id) }));
  }

  requestLoan(input: z.input<typeof loanSchema>): Loan {
    const actor = this.guard();
    const data = parse(loanSchema, input);
    if (data.emi > data.amount) throw validation("The EMI cannot exceed the amount");
    if (data.startMonth < today().slice(0, 7)) throw validation("Recovery cannot start in the past");
    if (actor.annualCtc && data.emi > actor.annualCtc / 12 / 2) throw validation("The EMI cannot exceed half of your monthly salary");
    if (this.list("loans", { userId: actor.id }).some((l) => l.status === "requested")) throw conflict("You already have a pending request");
    const loan = this.insert("loans", { ...data, userId: actor.id, status: "requested" });
    this.notifyMany(this.access.companyUsers().filter((u) => u.role === "finance" || u.role === "hr_admin").map((u) => u.id), `${data.kind === "loan" ? "Loan" : "Salary advance"} request`, `${actor.name} requested ${data.amount}`, "/app/payroll");
    return loan;
  }

  reviewLoan(id: string, approve: boolean): Loan {
    const actor = this.requirePayrollAdmin();
    const loan = this.get("loans", id);
    if (loan.status !== "requested") throw conflict("This request was already reviewed");
    if (loan.userId === actor.id) throw forbidden("Someone else must approve your request");
    const updated = this.patch("loans", id, { status: approve ? "approved" : "rejected", reviewedBy: actor.id });
    this.notify(loan.userId, `${loan.kind === "loan" ? "Loan" : "Advance"} ${updated.status}`, approve ? `Recovery of ${loan.emi}/month starts ${loan.startMonth}` : "Your request was not approved", "/app/payroll");
    this.audit("payroll.loan", "loans", `${updated.status} ${loan.kind} of ${loan.amount}`, id);
    return updated;
  }

  /* Full & final settlement ---------------------------------------------- */

  /**
   * Computes the full & final settlement for an approved separation:
   * salary for days worked in the final month, encashment of unused
   * encashable leave (basic/26 per day), gratuity after 5 years
   * (15/26 × basic × years), notice-period shortfall recovery
   * (gross/30 per day) and outstanding loan balances.
   */
  computeSettlement(separationId: string): Omit<Settlement, "id" | "createdAt" | "updatedAt" | "companyId" | "status"> {
    this.requirePayrollAdmin();
    const sep = this.get("separations", separationId);
    if (sep.status !== "approved" && sep.status !== "completed") throw validation("Accept the resignation first");
    const user = this.user(sep.userId);
    const lwd = sep.lastWorkingDay;
    const ctc = user.annualCtc ?? 0;
    const full = computeSalary(ctc, 30, 30);
    const basic = full.earnings.find((e) => e.label === "Basic")!.amount;
    const lines: { label: string; amount: number }[] = [];

    const month = lwd.slice(0, 7);
    const monthDays = daysInMonth(month).length;
    const finalMonthPaid = this.list("payrollRuns", { month }).some((r) => r.status === "locked" || r.status === "paid");
    if (!finalMonthPaid && ctc) {
      const worked = Number(lwd.slice(8));
      lines.push({ label: `Salary for ${worked} day(s) of ${month}`, amount: computeSalary(ctc, worked, monthDays).gross });
    }

    const year = lwd.slice(0, 4);
    const encashable = this.list("leaveTypes").filter((t) => t.encashable && t.paid);
    for (const t of encashable) {
      const mine = this.list("leaveRequests", { userId: user.id, leaveTypeId: t.id }).filter((r) => r.from.startsWith(year) && r.status === "approved");
      const used = mine.reduce((s, r) => s + r.days, 0);
      const joinedThisYear = user.joiningDate?.startsWith(year);
      const startMonth = t.prorate && joinedThisYear ? Number(user.joiningDate!.slice(5, 7)) - 1 : 0;
      const monthsServed = Math.max(0, Number(lwd.slice(5, 7)) - startMonth);
      const earned = Math.round(((t.annualQuota * monthsServed) / 12) * 2) / 2;
      const days = Math.max(0, earned - used);
      if (days > 0) lines.push({ label: `${t.name} encashment (${days} day(s))`, amount: round((basic / 26) * days) });
    }

    const years = user.joiningDate ? daysBetween(user.joiningDate, lwd) / 365.25 : 0;
    if (years >= 5) lines.push({ label: `Gratuity (${Math.floor(years)} years)`, amount: Math.min(2_000_000, round((15 / 26) * basic * Math.round(years))) });

    const required = this.ctx.company()!.settings.noticePeriodDays ?? 30;
    const served = daysBetween(sep.noticeDate, lwd);
    if (served < required) lines.push({ label: `Notice shortfall recovery (${required - served} day(s))`, amount: -round((full.gross / 30) * (required - served)) });

    for (const l of this.list("loans", { userId: user.id, status: "approved" })) {
      const outstanding = Math.max(0, l.amount - this.recovered(l.id));
      if (outstanding) lines.push({ label: `Outstanding ${l.kind}`, amount: -outstanding });
    }
    return { userId: user.id, separationId, lastWorkingDay: lwd, lines, net: lines.reduce((s, l) => s + l.amount, 0) };
  }

  /** Accepted or completed exits, with their settlement if one exists (payroll admins). */
  settlementCandidates(): { separationId: string; userId: string; name: string; lastWorkingDay: string; status: string; settlement?: Settlement }[] {
    this.requirePayrollAdmin();
    const settlements = this.list("settlements");
    return this.list("separations")
      .filter((s) => s.status === "approved" || s.status === "completed")
      .sort((a, b) => b.lastWorkingDay.localeCompare(a.lastWorkingDay))
      .map((s) => ({
        separationId: s.id,
        userId: s.userId,
        name: this.ctx.repo("users").findById(s.userId)?.name ?? "—",
        lastWorkingDay: s.lastWorkingDay,
        status: s.status,
        settlement: settlements.find((x) => x.separationId === s.id),
      }));
  }

  settlements(): Settlement[] {
    const actor = this.guard();
    const all = this.list("settlements").sort((a, b) => b.lastWorkingDay.localeCompare(a.lastWorkingDay));
    return this.canManage() ? all : all.filter((s) => s.userId === actor.id && s.status !== "draft");
  }

  /** Creates or recalculates the draft settlement for a separation. */
  draftSettlement(separationId: string): Settlement {
    const calc = this.computeSettlement(separationId);
    const existing = this.list("settlements", { separationId })[0];
    if (existing && existing.status !== "draft") throw conflict("This settlement is already approved");
    return existing ? this.patch("settlements", existing.id, calc) : this.insert("settlements", { ...calc, status: "draft" });
  }

  approveSettlement(id: string): Settlement {
    const actor = this.requirePayrollAdmin();
    const s = this.get("settlements", id);
    if (s.status !== "draft") throw conflict("Only a draft can be approved");
    const updated = this.patch("settlements", id, { status: "approved", approvedBy: actor.id });
    this.notify(s.userId, "Full & final settlement", `Your settlement of ${s.net} has been approved`, "/app/payroll");
    this.audit("payroll.settlement", "settlements", `Approved F&F of ${s.net}`, id);
    return updated;
  }

  markSettlementPaid(id: string): Settlement {
    this.requirePayrollAdmin();
    const s = this.get("settlements", id);
    if (s.status !== "approved") throw conflict("Approve the settlement first");
    for (const l of this.list("loans", { userId: s.userId, status: "approved" })) this.patch("loans", l.id, { status: "closed" });
    return this.patch("settlements", id, { status: "paid", paidAt: nowIso() });
  }
}

function nextDay(d: string): string {
  const dt = new Date(`${d}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + 1);
  return dt.toISOString().slice(0, 10);
}

/* ======================================================================== */
/* Expenses                                                                 */
/* ======================================================================== */

/** Per-claim limits by category (₹). Claims above need a receipt and stay within the cap. */
export const EXPENSE_LIMITS: Record<ExpenseClaim["category"], number> = {
  travel: 50_000,
  meals: 5_000,
  internet: 3_000,
  equipment: 100_000,
  training: 100_000,
  other: 25_000,
};
export const RECEIPT_REQUIRED_ABOVE = 2_000;

const expenseSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(80),
  category: z.enum(["travel", "meals", "internet", "equipment", "training", "other"]),
  amount: z.number().gt(0, "Enter an amount").max(10_000_000),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  description: z.string().trim().max(400).default(""),
  receiptFileId: z.string().optional().transform((v) => v || undefined),
});

export class ExpenseService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "expenses");
  }

  /** Finance and HR see every claim; managers their team's; others their own. */
  claims(): ExpenseClaim[] {
    const actor = this.guard();
    const all = this.list("expenses").sort((a, b) => b.date.localeCompare(a.date));
    const visible = this.access.isFinance(actor) ? all : this.visibleOrActionable(all, actor);
    return this.approvals.annotate(visible, actor);
  }

  submit(input: z.input<typeof expenseSchema>): ExpenseClaim {
    const actor = this.guard();
    const data = parse(expenseSchema, input);
    if (data.date > today()) throw validation("The expense date is in the future");
    if (daysBetween(data.date, today()) > 90) throw validation("Claims must be submitted within 90 days");
    const limit = EXPENSE_LIMITS[data.category];
    if (data.amount > limit) throw validation(`${data.category} claims are limited to ₹${limit.toLocaleString("en-IN")} each`);
    if (data.amount > RECEIPT_REQUIRED_ABOVE && !data.receiptFileId) throw validation(`Attach a receipt for claims above ₹${RECEIPT_REQUIRED_ABOVE.toLocaleString("en-IN")}`);
    if (data.receiptFileId) {
      const file = this.ctx.repo("files").findById(data.receiptFileId);
      if (!file || file.companyId !== this.ctx.companyId() || file.purpose !== "receipt" || file.uploadedBy !== actor.id) throw validation("Upload the receipt again");
    }
    const claim = this.insert("expenses", { ...data, userId: actor.id, status: "submitted", approverId: actor.managerId, approval: this.approvals.start("expense") });
    this.notifyMany(this.approvals.approversFor(claim), "Expense claim", `${actor.name} claimed ${data.amount} for ${data.title}`, "/app/expenses");
    return claim;
  }

  review(id: string, approve: boolean, note?: string): ExpenseClaim {
    const actor = this.guard();
    const claim = this.get("expenses", id);
    const { approval, outcome } = this.approvals.decide(actor, claim, approve, note);
    if (!outcome) {
      const next = this.patch("expenses", id, { approval });
      this.notifyMany(this.approvals.approversFor(next), "Expense claim", `"${claim.title}" (${claim.amount}) needs your approval`, "/app/expenses");
      return next;
    }
    const updated = this.patch("expenses", id, { approval, status: outcome, reviewedBy: actor.id, reviewNote: note });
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

  /** Spend limits shown on the claim form. */
  policy() {
    this.guard();
    return { limits: EXPENSE_LIMITS, receiptRequiredAbove: RECEIPT_REQUIRED_ABOVE, submitWithinDays: 90 };
  }
}
