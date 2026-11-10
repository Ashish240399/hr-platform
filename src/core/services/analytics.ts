import { forbidden } from "../domain/errors";
import { daysInMonth, monthKey, shiftDays, today } from "../infrastructure/dates";
import { CANDIDATE_STAGES } from "./talent";
import { TenantService } from "./base";
import type { ServiceContext } from "./context";

/** Cross-module dashboards. Each section only appears when its module is on. */
export class AnalyticsService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "analytics");
  }

  report() {
    const actor = this.guard();
    if (actor.role !== "hr_admin" && actor.role !== "finance") throw forbidden();
    const has = (m: Parameters<ServiceContext["canAccess"]>[0]) => this.ctx.effectiveModules().includes(m);
    const users = this.access.companyUsers();
    const active = users.filter((u) => u.status !== "exited" && u.status !== "disabled");
    const departments = this.list("departments");
    const year = today().slice(0, 4);

    const headcountByDept = departments
      .map((d) => ({ label: d.name, value: active.filter((u) => u.departmentId === d.id).length }))
      .concat([{ label: "Unassigned", value: active.filter((u) => !u.departmentId).length }])
      .filter((x) => x.value > 0);

    const byType = (["full_time", "part_time", "contract", "intern"] as const).map((t) => ({
      label: t.replace("_", " "),
      value: active.filter((u) => (u.employmentType ?? "full_time") === t).length,
    }));

    const exitsThisYear = users.filter((u) => u.status === "exited" && u.updatedAt.startsWith(year)).length;
    const joinersThisYear = users.filter((u) => u.joiningDate?.startsWith(year)).length;
    const attrition = active.length ? Math.round((exitsThisYear / (active.length + exitsThisYear)) * 1000) / 10 : 0;

    let attendanceTrend: { label: string; value: number }[] = [];
    if (has("attendance")) {
      const records = this.list("attendance");
      attendanceTrend = Array.from({ length: 14 }, (_, i) => shiftDays(today(), i - 13)).map((d) => ({
        label: d.slice(5),
        value: records.filter((r) => r.date === d && r.status !== "absent").length,
      }));
    }

    let leaveByType: { label: string; value: number }[] = [];
    if (has("leave")) {
      const reqs = this.list("leaveRequests", { status: "approved" }).filter((r) => r.from.startsWith(year));
      leaveByType = this.list("leaveTypes").map((t) => ({
        label: t.name,
        value: reqs.filter((r) => r.leaveTypeId === t.id).reduce((s, r) => s + r.days, 0),
      }));
    }

    let payrollCost: { label: string; value: number }[] = [];
    if (has("payroll")) {
      payrollCost = this.list("payrollRuns")
        .sort((a, b) => a.month.localeCompare(b.month))
        .slice(-6)
        .map((r) => ({ label: r.month, value: r.totalGross }));
    }

    let expenseByCategory: { label: string; value: number }[] = [];
    if (has("expenses")) {
      const claims = this.list("expenses").filter((c) => c.status === "approved" || c.status === "reimbursed");
      expenseByCategory = ["travel", "meals", "internet", "equipment", "training", "other"].map((c) => ({
        label: c,
        value: claims.filter((x) => x.category === c).reduce((s, x) => s + x.amount, 0),
      })).filter((x) => x.value > 0);
    }

    let hiringFunnel: { label: string; value: number }[] = [];
    if (has("recruitment")) {
      const cands = this.list("candidates");
      hiringFunnel = CANDIDATE_STAGES.map((s) => ({ label: s, value: cands.filter((c) => c.stage === s).length }));
    }

    const monthDays = daysInMonth(monthKey(today())).length;
    return {
      headcount: active.length,
      joinersThisYear,
      exitsThisYear,
      attrition,
      monthDays,
      headcountByDept,
      byType,
      attendanceTrend,
      leaveByType,
      payrollCost,
      expenseByCategory,
      hiringFunnel,
    };
  }
}
