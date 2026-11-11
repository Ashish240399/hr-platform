import { forbidden, validation } from "../domain/errors";
import type { ModuleId, User } from "../domain/types";
import type { Cell } from "../infrastructure/csv";
import { today } from "../infrastructure/dates";
import type { ServiceContext } from "./context";
import { computeTax, ExpenseService, financialYear, PayrollService } from "./money";
import { EmployeeService } from "./people";
import { LeaveService, AttendanceService, TimesheetService } from "./time";
import { AssetService, AuditService, HelpdeskService } from "./workplace";

/** A tabular export, independent of file format (CSV now, Excel/PDF later). */
export interface Report {
  filename: string;
  title: string;
  columns: string[];
  rows: Cell[][];
}

export interface DatasetInfo {
  id: string;
  label: string;
  module: ModuleId;
  params: ("month" | "year" | "runId" | "from" | "to" | "financialYear")[];
}

/** Every exportable dataset. Access is enforced by the underlying services. */
export const DATASETS: DatasetInfo[] = [
  { id: "employees", label: "Employee directory", module: "employees", params: [] },
  { id: "employees_template", label: "Employee import template", module: "employees", params: [] },
  { id: "attendance", label: "Attendance register", module: "attendance", params: ["month"] },
  { id: "leave", label: "Leave requests", module: "leave", params: ["year"] },
  { id: "leave_balances", label: "Leave balances", module: "leave", params: ["year"] },
  { id: "payroll_register", label: "Payroll register", module: "payroll", params: ["runId"] },
  { id: "bank_advice", label: "Bank transfer advice", module: "payroll", params: ["runId"] },
  { id: "statutory", label: "PF / ESI / PT statement", module: "payroll", params: ["runId"] },
  { id: "form16", label: "Annual tax statement (Form 16 summary)", module: "payroll", params: ["financialYear"] },
  { id: "expenses", label: "Expense claims", module: "expenses", params: ["from", "to"] },
  { id: "timesheets", label: "Timesheets", module: "timesheets", params: ["from", "to"] },
  { id: "assets", label: "Asset register", module: "assets", params: [] },
  { id: "helpdesk", label: "Helpdesk tickets", module: "helpdesk", params: [] },
  { id: "audit", label: "Audit log", module: "audit", params: [] },
];

export type ReportParams = Partial<Record<DatasetInfo["params"][number], string>>;

const fmtDate = (s?: string) => s ?? "";

/**
 * Builds reports by calling the same services the screens use, so an
 * export never shows more than the caller could see in the app.
 */
export class ReportService {
  constructor(private readonly ctx: ServiceContext) {}

  /** Datasets the caller may export. */
  available(): DatasetInfo[] {
    return DATASETS.filter((d) => this.ctx.canAccess(d.module));
  }

  build(datasetId: string, params: ReportParams = {}): Report {
    const ds = DATASETS.find((d) => d.id === datasetId);
    if (!ds) throw validation("Unknown report");
    if (!this.ctx.canAccess(ds.module)) throw forbidden();
    const company = this.ctx.company()!;
    const slug = company.slug;
    const names = new Map(this.ctx.repo("users").findAll({ where: { companyId: company.id } }).map((u) => [u.id, u] as const));
    const person = (id?: string) => (id ? names.get(id)?.name ?? "" : "");
    const code = (id?: string) => (id ? names.get(id)?.employeeCode ?? "" : "");
    const lookup = <K extends "departments" | "designations" | "locations">(c: K) =>
      new Map(this.ctx.repo(c).findAll({ where: { companyId: company.id } as never }).map((x) => [x.id, x.name] as const));
    const out = (suffix: string, title: string, columns: string[], rows: Cell[][]): Report => ({ filename: `${slug}-${suffix}`, title, columns, rows });

    switch (datasetId) {
      case "employees": {
        const actor = this.ctx.requireActor();
        const full = actor.role === "hr_admin" || actor.role === "finance";
        const depts = lookup("departments"), desigs = lookup("designations"), locs = lookup("locations");
        const list = new EmployeeService(this.ctx).directory(true);
        return out("employees", "Employee directory",
          ["Employee ID", "Name", "Email", "Role", "Status", "Department", "Designation", "Location", "Manager", "Joining date", "Employment type", "Phone", ...(full ? ["Annual CTC", "PAN", "UAN", "Bank", "IFSC"] : [])],
          list.map((u) => [u.employeeCode, u.name, u.email, u.role, u.status, depts.get(u.departmentId ?? ""), desigs.get(u.designationId ?? ""), locs.get(u.locationId ?? ""), person(u.managerId), fmtDate(u.joiningDate), u.employmentType, u.phone,
            ...(full ? [u.annualCtc, u.pan, u.uan, u.bankName, u.ifsc] : [])]));
      }
      case "employees_template":
        new EmployeeService(this.ctx).probationsDue(0); // HR-only check
        return out("employee-import-template", "Employee import template",
          ["name", "email", "role", "employee_code", "department", "designation", "location", "manager_email", "joining_date", "employment_type", "phone", "annual_ctc"],
          [["Asha Verma", "asha.verma@example.com", "employee", "", "Engineering", "Software Engineer", "Bengaluru HQ", "manager@example.com", today(), "full_time", "9876543210", "900000"]]);
      case "attendance": {
        const month = params.month ?? today().slice(0, 7);
        const rows = new AttendanceService(this.ctx).month(month).sort((a, b) => a.date.localeCompare(b.date) || person(a.userId).localeCompare(person(b.userId)));
        return out(`attendance-${month}`, `Attendance ${month}`, ["Date", "Employee ID", "Employee", "Status", "In", "Out", "Hours", "Overtime (min)", "Source", "Note"],
          rows.map((r) => [r.date, code(r.userId), person(r.userId), r.status, r.clockIn, r.clockOut, (r.workMinutes / 60).toFixed(2), r.overtimeMinutes ?? 0, r.source, r.note]));
      }
      case "leave": {
        const year = params.year ?? today().slice(0, 4);
        const svc = new LeaveService(this.ctx);
        const types = new Map(svc.types(true).map((t) => [t.id, t.name] as const));
        const rows = svc.requests().filter((r) => r.from.startsWith(year));
        return out(`leave-${year}`, `Leave requests ${year}`, ["Employee ID", "Employee", "Type", "From", "To", "Days", "Status", "Reason", "Reviewed by"],
          rows.map((r) => [code(r.userId), person(r.userId), types.get(r.leaveTypeId), r.from, r.to, r.days, r.status, r.reason, person(r.reviewedBy)]));
      }
      case "leave_balances": {
        const year = params.year ?? today().slice(0, 4);
        const svc = new LeaveService(this.ctx);
        const people = new EmployeeService(this.ctx).team();
        const me = this.ctx.requireActor();
        const all = [me, ...people.filter((p) => p.id !== me.id)] as Pick<User, "id">[];
        const rows: Cell[][] = [];
        for (const p of all)
          for (const b of svc.balances(p.id, year)) if (b.type.paid) rows.push([code(p.id), person(p.id), b.type.name, b.accrued, b.carriedForward, b.used, b.pending, b.available]);
        return out(`leave-balances-${year}`, `Leave balances ${year}`, ["Employee ID", "Employee", "Type", "Accrued", "Carried forward", "Used", "Pending", "Available"], rows);
      }
      case "payroll_register":
      case "bank_advice":
      case "statutory": {
        if (!params.runId) throw validation("Pick a payroll run");
        const svc = new PayrollService(this.ctx);
        const run = svc.run(params.runId);
        const slips = svc.runPayslips(run.id).sort((a, b) => code(a.userId).localeCompare(code(b.userId)));
        const line = (lines: { label: string; amount: number }[] | undefined, prefix: string) => lines?.filter((l) => l.label.startsWith(prefix)).reduce((s, l) => s + l.amount, 0) ?? 0;
        if (datasetId === "payroll_register")
          return out(`payroll-${run.month}`, `Payroll register ${run.month}`, ["Employee ID", "Employee", "Payable days", "LOP days", "Basic", "HRA", "Special", "Reimbursement", "Gross", "PF", "ESI", "PT", "TDS", "Loan EMI", "Deductions", "Net pay", "Regime"],
            slips.map((p) => [code(p.userId), person(p.userId), p.payableDays, p.lopDays, line(p.earnings, "Basic"), line(p.earnings, "House Rent"), line(p.earnings, "Special"), line(p.earnings, "Expense"), p.gross,
              line(p.deductions, "Provident"), line(p.deductions, "ESI"), line(p.deductions, "Professional"), line(p.deductions, "TDS"), line(p.deductions, "Loan") + line(p.deductions, "Salary advance"), p.totalDeductions, p.net, p.regime ?? "new"]));
        if (datasetId === "bank_advice")
          return out(`bank-advice-${run.month}`, `Bank advice ${run.month}`, ["Employee ID", "Beneficiary name", "Bank", "Account number", "IFSC", "Amount", "Narration"],
            slips.map((p) => { const u = names.get(p.userId); return [code(p.userId), u?.name, u?.bankName, u?.bankAccount, u?.ifsc, p.net, `Salary ${run.month}`]; }));
        return out(`statutory-${run.month}`, `PF / ESI / PT ${run.month}`, ["Employee ID", "Employee", "UAN", "ESIC no.", "Gross", "PF (employee)", "PF (employer)", "ESI (employee)", "ESI (employer)", "PT"],
          slips.map((p) => { const u = names.get(p.userId); return [code(p.userId), u?.name, u?.uan, u?.esicNumber, p.gross, line(p.deductions, "Provident"), line(p.employerContributions, "Employer PF"), line(p.deductions, "ESI"), line(p.employerContributions, "Employer ESI"), line(p.deductions, "Professional")]; }));
      }
      case "form16": {
        const fy = params.financialYear ?? financialYear(today());
        const [startYear] = fy.split("-").map(Number);
        const from = `${startYear}-04`, to = `${startYear + 1}-03`;
        const svc = new PayrollService(this.ctx);
        const actor = this.ctx.requireActor();
        const slips = svc.canManage()
          ? svc.runs().filter((r) => (r.status === "locked" || r.status === "paid") && r.month >= from && r.month <= to).flatMap((r) => svc.runPayslips(r.id))
          : svc.myPayslips().filter((p) => p.month >= from && p.month <= to);
        const byUser = new Map<string, typeof slips>();
        for (const p of slips) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
        const decls = new Map(svc.declarations().filter((d) => d.financialYear === fy).map((d) => [d.userId, d] as const));
        const rows: Cell[][] = [];
        for (const [userId, list] of byUser) {
          if (!svc.canManage() && userId !== actor.id) continue;
          const gross = list.reduce((s, p) => s + p.gross - (p.earnings.find((e) => e.label === "Expense reimbursement")?.amount ?? 0), 0);
          const basic = list.reduce((s, p) => s + (p.earnings.find((e) => e.label === "Basic")?.amount ?? 0), 0);
          const tds = list.reduce((s, p) => s + p.deductions.filter((d) => d.label.startsWith("TDS")).reduce((x, d) => x + d.amount, 0), 0);
          const decl = decls.get(userId);
          const tax = computeTax(gross, decl && decl.status === "verified" ? decl : { regime: decl?.regime ?? "new" }, basic);
          rows.push([code(userId), person(userId), names.get(userId)?.pan, fy, list.length, gross, tax.regime, tax.standardDeduction, tax.hraExemption, tax.deductions, tax.taxable, tax.tax, tds, tax.tax - tds]);
        }
        return out(`form16-${fy}`, `Annual tax statement ${fy}`, ["Employee ID", "Employee", "PAN", "Financial year", "Months paid", "Gross salary", "Regime", "Standard deduction", "HRA exemption", "Chapter VI-A deductions", "Taxable income", "Tax liability", "TDS deducted", "Balance (payable/refund)"], rows);
      }
      case "expenses": {
        const from = params.from ?? `${today().slice(0, 4)}-01-01`, to = params.to ?? today();
        const rows = new ExpenseService(this.ctx).claims().filter((c) => c.date >= from && c.date <= to);
        return out(`expenses-${from}-to-${to}`, "Expense claims", ["Date", "Employee ID", "Employee", "Title", "Category", "Amount", "Status", "Receipt", "Reviewed by", "Reimbursed at"],
          rows.map((c) => [c.date, code(c.userId), person(c.userId), c.title, c.category, c.amount, c.status, c.receiptFileId ? "yes" : "no", person(c.reviewedBy), c.reimbursedAt?.slice(0, 10)]));
      }
      case "timesheets": {
        const from = params.from ?? `${today().slice(0, 7)}-01`, to = params.to ?? today();
        const svc = new TimesheetService(this.ctx);
        const projects = new Map(svc.projects().map((p) => [p.id, p] as const));
        const rows = svc.entries({ from, to });
        return out(`timesheets-${from}-to-${to}`, "Timesheets", ["Date", "Employee ID", "Employee", "Project", "Client", "Billable", "Hours", "Status", "Note"],
          rows.map((e) => { const p = projects.get(e.projectId); return [e.date, code(e.userId), person(e.userId), p?.name, p?.client, p?.billable ? "yes" : "no", e.hours, e.status, e.note]; }));
      }
      case "assets": {
        const rows = new AssetService(this.ctx).assets();
        return out("assets", "Asset register", ["Name", "Type", "Serial no.", "Value", "Status", "Assigned to", "Assigned on"],
          rows.map((a) => [a.name, a.type, a.serialNo, a.value, a.status, person(a.assignedTo), a.assignedAt]));
      }
      case "helpdesk": {
        const rows = new HelpdeskService(this.ctx).tickets();
        return out("helpdesk", "Helpdesk tickets", ["Raised", "Raised by", "Category", "Subject", "Priority", "Status", "Assignee", "Comments"],
          rows.map((t) => [t.createdAt.slice(0, 10), person(t.raisedBy), t.category, t.subject, t.priority, t.status, person(t.assigneeId), t.comments.length]));
      }
      case "audit": {
        const rows = new AuditService(this.ctx).entries();
        return out("audit-log", "Audit log", ["When", "Actor", "Action", "Entity", "Details"],
          rows.map((e) => [e.createdAt, person(e.actorId) || "Platform support", e.action, e.entity, e.details]));
      }
      default:
        throw validation("Unknown report");
    }
  }
}
