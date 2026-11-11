import { describe, expect, it } from "vitest";
import { ALL_MODULE_IDS, ModuleCatalog } from "@/core/modules/catalog";
import { setup } from "./helpers";

const acmeUsers = [
  ["hr@acme.test", "hr_admin"],
  ["manager@acme.test", "manager"],
  ["finance@acme.test", "finance"],
  ["recruiter@acme.test", "recruiter"],
  ["employee@acme.test", "employee"],
] as const;

describe("role based service access", () => {
  it.each(acmeUsers)("applies the catalog module policy for %s (%s)", (email, role) => {
    const { c, as } = setup();
    as(email);

    for (const moduleId of ALL_MODULE_IDS) {
      expect(c.ctx.canAccess(moduleId), `${role} → ${moduleId}`).toBe(ModuleCatalog.roleCanUse(moduleId, role));
    }
  });

  it("keeps platform access separate from tenant modules", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");

    expect(ALL_MODULE_IDS.every((id) => !c.ctx.canAccess(id))).toBe(true);
    expect(c.platform.overview().total).toBeGreaterThan(0);
    expect(() => c.employees.directory()).toThrow(/No active company/);
  });

  it("lets employees use self-service actions while protecting administrative writes", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const employee = c.auth.current()!;
    const pending = c.repos.get("leaveRequests").findOne({ companyId: employee.companyId, status: "pending" })!;
    const approvedClaim = c.repos.get("expenses").findOne({ companyId: employee.companyId, status: "approved" })!;

    expect(c.leave.balances().length).toBeGreaterThan(0);
    expect(c.payroll.myPayslips().every((p) => p.userId === employee.id)).toBe(true);
    expect(() => c.leave.review(pending.id, true)).toThrow(/permission/i);
    expect(() => c.employees.create({ name: "Unauthorized User", email: "bad@acme.test", role: "employee" })).toThrow(/HR admins/i);
    expect(() => c.leave.saveType({ name: "Extra leave", code: "XL", annualQuota: 1, paid: true, carryForward: false })).toThrow(/HR admins/i);
    expect(() => c.payroll.runs()).toThrow(/Payroll admins/i);
    expect(() => c.expenses.reimburse(approvedClaim.id)).toThrow(/Finance only/i);
    expect(() => c.platform.companies()).toThrow(/Platform owner/i);
    expect(() => c.platform.plans()).toThrow(/Platform owner/i);
    expect(() => c.platform.plan("starter")).toThrow(/Platform owner/i);
    expect(() => c.platform.metrics(c.repos.get("companies").findOne({ slug: "acme" })!)).toThrow(/Platform owner/i);
  });

  it("limits managers to their reporting tree and their allowed approvals", () => {
    const { c, as } = setup();
    as("sales.lead@acme.test");
    const employeeRequest = c.repos.get("leaveRequests").findOne({
      companyId: c.ctx.companyId(), status: "pending",
      userId: c.repos.get("users").findOne({ email: "employee@acme.test" })!.id,
    })!;

    expect(() => c.leave.review(employeeRequest.id, true)).toThrow(/permission/i);
    expect(() => c.employees.update(c.repos.get("users").findOne({ email: "employee@acme.test" })!.id, { annualCtc: 1 })).toThrow(/not found|permission/i);
    expect(() => c.organization.saveDepartment({ name: "Unauthorized", code: "UN" })).toThrow(/HR admins/i);
    expect(() => c.platform.setStatus(c.ctx.companyId(), "suspended")).toThrow(/Platform owner/i);
  });

  it("gives finance payroll and analytics access without HR-only privileges", () => {
    const { c, as } = setup();
    as("finance@acme.test");

    expect(c.payroll.runs().length).toBeGreaterThan(0);
    expect(c.analytics.report()).toBeDefined();
    expect(() => c.audit.entries()).toThrow(/permission/i);
    expect(() => c.employees.create({ name: "Finance Hire", email: "finance-hire@acme.test", role: "employee" })).toThrow(/HR admins/i);
    expect(() => c.payroll.unlock(c.payroll.runs()[0].id, "valid reason")).toThrow(/HR admin/i);
  });

  it("gives recruiters hiring access without employee or payroll administration", () => {
    const { c, as } = setup();
    as("recruiter@acme.test");

    expect(c.recruitment.jobs().length).toBeGreaterThan(0);
    expect(() => c.recruitment.saveJob({ title: "New role" })).not.toThrow();
    expect(() => c.employees.create({ name: "Recruiter Hire", email: "recruiter-hire@acme.test", role: "employee" })).toThrow(/HR admins/i);
    expect(() => c.payroll.runs()).toThrow(/Payroll admins/i);
    expect(() => c.analytics.report()).toThrow(/permission/i);
  });

  it("limits tenant data reads and lookups to the active company", () => {
    const { c, as } = setup();
    as("hr@brightside.test");
    const acmeEmployee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;

    expect(c.employees.directory().every((u) => u.companyId === c.ctx.companyId())).toBe(true);
    expect(() => c.employees.profile(acmeEmployee.id)).toThrow(/not found/i);
    expect(() => c.leave.review(c.repos.get("leaveRequests").findOne({ userId: acmeEmployee.id })!.id, true)).toThrow(/not found/i);
  });

  it("stamps new tenant records with the authenticated company and ignores caller ownership fields", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const brightsideId = c.repos.get("companies").findOne({ slug: "brightside" })!.id;
    const record = c.announcements.save({
      title: "Company update", body: "A verified announcement.", audience: "all", pinned: false,
      requiresAck: false, companyId: brightsideId,
    } as never);

    expect(record.companyId).toBe(c.ctx.companyId());
  });
});
