import { describe, expect, it } from "vitest";
import { today } from "@/core/infrastructure/dates";
import { setup } from "./helpers";

describe("person-level data privacy", () => {
  it("limits personal records to the employee while stripping private colleague fields", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const actor = c.auth.current()!;
    const anotherEmployee = c.repos.get("users").findAll({
      where: { companyId: actor.companyId, role: "employee" },
    }).find((user) => user.id !== actor.id)!;

    // The company directory and colleague profiles are intentionally visible,
    // but personal and compensation fields must not be exposed to employees.
    const colleague = c.employees.profile(anotherEmployee.id);
    expect(colleague.id).toBe(anotherEmployee.id);
    expect((colleague as Record<string, unknown>).password).toBeUndefined();
    expect(colleague.annualCtc).toBeUndefined();
    expect(colleague.bankAccount).toBeUndefined();
    expect(colleague.pan).toBeUndefined();
    expect(colleague.dateOfBirth).toBeUndefined();
    expect(colleague.emergencyContact).toBeUndefined();

    expect(c.attendance.month(today().slice(0, 7)).every((r) => r.userId === actor.id)).toBe(true);
    expect(c.attendance.forDate(today()).every((r) => r.userId === actor.id)).toBe(true);
    expect(c.leave.requests().every((r) => r.userId === actor.id)).toBe(true);
    expect(() => c.leave.balances(anotherEmployee.id)).toThrow(/permission/i);
    expect(c.timesheets.entries().every((e) => e.userId === actor.id)).toBe(true);
    expect(c.payroll.myPayslips().every((p) => p.userId === actor.id)).toBe(true);
    expect(() => c.payroll.structure(anotherEmployee.id)).toThrow(/Payroll admins/i);
    expect(c.expenses.claims().every((claim) => claim.userId === actor.id)).toBe(true);
    expect(c.performance.goals().every((goal) => goal.userId === actor.id)).toBe(true);
    expect(c.performance.reviews().every((review) => review.userId === actor.id)).toBe(true);
    expect(c.lifecycle.tasks().every((task) => task.userId === actor.id)).toBe(true);
    expect(c.lifecycle.separations().every((separation) => separation.userId === actor.id)).toBe(true);
    expect(c.helpdesk.tickets().every((ticket) => ticket.raisedBy === actor.id || ticket.assigneeId === actor.id)).toBe(true);
    expect(c.assets.assets().every((asset) => asset.assignedTo === actor.id)).toBe(true);
    expect(c.workspace.notifications().every((notification) => notification.userId === actor.id)).toBe(true);
    expect(c.documents.documents().every((doc) => !doc.userId || doc.userId === actor.id)).toBe(true);
  });

  it("lets managers see their direct and indirect reports but not unrelated employees' records", () => {
    const { c, as } = setup();
    as("manager@acme.test");
    const manager = c.auth.current()!;
    const unrelatedManager = c.repos.get("users").findOne({ email: "sales.lead@acme.test" })!;
    const unrelatedReport = c.repos.get("users").findOne({ managerId: unrelatedManager.id })!;

    expect(c.employees.team().some((user) => user.id === unrelatedReport.id)).toBe(false);
    expect(c.employees.team().some((user) => user.email === "employee@acme.test")).toBe(true);
    expect(c.attendance.month(today().slice(0, 7)).some((record) => record.userId === unrelatedReport.id)).toBe(false);
    expect(c.leave.requests().some((request) => request.userId === unrelatedReport.id)).toBe(false);
    expect(c.expenses.claims().some((claim) => claim.userId === unrelatedReport.id)).toBe(false);
    expect(c.timesheets.entries().some((entry) => entry.userId === unrelatedReport.id)).toBe(false);
    expect(c.performance.goals().some((goal) => goal.userId === unrelatedReport.id)).toBe(false);
    expect(c.lifecycle.separations().some((separation) => separation.userId === unrelatedReport.id)).toBe(false);
    expect(manager.role).toBe("manager");
  });

  it("allows HR and finance their documented broader views while keeping credentials private", () => {
    const { c, as } = setup();
    as("finance@acme.test");
    const finance = c.auth.current()!;
    const colleague = c.repos.get("users").findOne({ email: "employee@acme.test" })!;

    const financeView = c.employees.profile(colleague.id);
    expect(financeView.annualCtc).toBeGreaterThan(0);
    expect(financeView.bankAccount).toBeDefined();
    expect(financeView.pan).toBeDefined();
    expect((financeView as Record<string, unknown>).password).toBeUndefined();
    expect(c.expenses.claims().some((claim) => claim.userId !== finance.id)).toBe(true);

    c.auth.logout();
    as("hr@acme.test");
    expect(c.employees.directory().some((user) => user.id === colleague.id)).toBe(true);
    expect(c.audit.entries().length).toBeGreaterThan(0);
  });
});
