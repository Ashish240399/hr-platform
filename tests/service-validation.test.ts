import { describe, expect, it } from "vitest";
import { DomainError } from "@/core/domain/errors";
import { today, shiftDays } from "@/core/infrastructure/dates";
import { setup } from "./helpers";

function expectCode(action: () => unknown, code: DomainError["code"]) {
  let thrown: unknown;
  try {
    action();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(DomainError);
  expect(thrown).toMatchObject({ code });
}

describe("runtime validation at service boundaries", () => {
  it("validates employee, organization, and workspace inputs", () => {
    const { c, as } = setup();
    as("hr@acme.test");

    expectCode(() => c.employees.create({ name: "x", email: "bad", role: "employee" }), "VALIDATION");
    expectCode(() => c.employees.update(c.auth.current()!.id, { annualCtc: -1 }), "VALIDATION");
    expectCode(() => c.organization.saveDepartment({ name: "x", code: "A" }), "VALIDATION");
    expectCode(() => c.organization.saveDesignation({ name: "Lead", level: 0 }), "VALIDATION");
    expectCode(() => c.organization.saveLocation({ name: "HQ", city: "", country: "India" }), "VALIDATION");
    expectCode(() => c.timesheets.saveProject({ name: "x", code: "TOOLONGCODE", memberIds: [] }), "VALIDATION");
    expectCode(() => c.workspace.updateSettings({ ...c.workspace.company().settings, workWeek: [] }), "VALIDATION");
    expectCode(() => c.workspace.updateSettings({ ...c.workspace.company().settings, shiftStart: "18:00", shiftEnd: "09:00" }), "VALIDATION");
  });

  it("validates attendance, leave, and timesheet dates, ranges, and limits", () => {
    const { c, as } = setup();
    as("employee@acme.test");

    expectCode(() => c.attendance.requestRegularization({ date: "tomorrow", clockIn: "09:00", clockOut: "18:00", reason: "Forgot to clock in" }), "VALIDATION");
    expectCode(() => c.attendance.requestRegularization({ date: shiftDays(today(), 1), clockIn: "09:00", clockOut: "18:00", reason: "Forgot to clock in" }), "VALIDATION");
    expectCode(() => c.leave.apply({ leaveTypeId: "", from: today(), to: today(), reason: "No" }), "VALIDATION");
    expectCode(() => c.leave.apply({ leaveTypeId: c.leave.types()[0].id, from: shiftDays(today(), 10), to: today(), reason: "Range reversed" }), "VALIDATION");
    const project = c.repos.get("projects").findOne({ companyId: c.ctx.companyId() })!;
    expectCode(() => c.timesheets.log({ projectId: project.id, date: today(), hours: 24.1 }), "VALIDATION");
    expectCode(() => c.timesheets.log({ projectId: project.id, date: shiftDays(today(), 1), hours: 1 }), "VALIDATION");
  });

  it("validates HR-maintained leave types and holidays, including duplicates", () => {
    const { c, as } = setup();
    as("hr@acme.test");

    expectCode(() => c.leave.saveType({ name: "x", code: "TOOLONG", annualQuota: 400, paid: true, carryForward: false }), "VALIDATION");
    expectCode(() => c.leave.saveType({ name: "Duplicate", code: "cl", annualQuota: 1, paid: true, carryForward: false }), "CONFLICT");
    const existingHoliday = c.leave.holidays()[0];
    expectCode(() => c.leave.saveHoliday({ name: "Another holiday", date: existingHoliday.date, optional: false }), "CONFLICT");
    expectCode(() => c.leave.saveHoliday({ name: "x", date: "2026-01-01", optional: false }), "VALIDATION");
  });

  it("validates payroll months, expense amounts, and future dates", () => {
    const { c, as } = setup();
    as("finance@acme.test");

    expectCode(() => c.payroll.createRun("2026-13"), "VALIDATION");
    expectCode(() => c.payroll.createRun(shiftDays(today(), 40).slice(0, 7)), "VALIDATION");
    expectCode(() => c.expenses.submit({ title: "Taxi", category: "travel", amount: 0, date: today() }), "VALIDATION");
    expectCode(() => c.expenses.submit({ title: "Taxi", category: "travel", amount: 50, date: shiftDays(today(), 1) }), "VALIDATION");
  });

  it("validates announcements, documents, helpdesk tickets, and comments", () => {
    const { c, as } = setup();
    as("hr@acme.test");

    expectCode(() => c.announcements.save({ title: "x", body: "y", audience: "all" }), "VALIDATION");
    expectCode(() => c.announcements.save({ title: "Valid title", body: "Valid body", audience: "department" }), "VALIDATION");
    expectCode(() => c.documents.save({ title: "x", category: "policy", body: "text" }), "VALIDATION");
    expectCode(() => c.helpdesk.raise({ category: "it", subject: "x", description: "y" }), "VALIDATION");
    const ticket = c.helpdesk.tickets()[0];
    expectCode(() => c.helpdesk.comment(ticket.id, "  "), "VALIDATION");
    expectCode(() => c.helpdesk.update(ticket.id, { priority: "invalid" } as never), "VALIDATION");
  });

  it("validates asset, performance, and recognition inputs", () => {
    const { c, as } = setup();
    as("hr@acme.test");

    expectCode(() => c.assets.save({ name: "Laptop", type: "laptop", serialNo: "", value: -1 }), "VALIDATION");
    expectCode(() => c.performance.saveGoal({ title: "x", dueDate: "not-a-date", weight: 200 }), "VALIDATION");
    expectCode(() => c.performance.createCycle({ name: "Cycle", periodStart: "2026-12-31", periodEnd: "2026-01-01" }), "VALIDATION");
    const cycle = c.performance.createCycle({ name: "Rating cycle", periodStart: today(), periodEnd: shiftDays(today(), 30) });
    c.performance.startCycle(cycle.id);
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const review = c.repos.get("reviews").findOne({ cycleId: cycle.id, userId: employee.id })!;
    c.repos.get("reviews").update(review.id, { status: "pending_manager" });
    expectCode(() => c.performance.submitManager(review.id, { rating: 6, comment: "Rating outside the allowed range" }), "VALIDATION");
    expectCode(() => c.recognition.give({ toId: c.auth.current()!.id, badge: "leader", message: "Great work" }), "VALIDATION");
  });

  it("validates recruitment and lifecycle workflows", () => {
    const { c, as } = setup();
    as("recruiter@acme.test");

    expectCode(() => c.recruitment.addCandidate({ jobId: "missing", name: "A Candidate", email: "not-an-email" }), "VALIDATION");
    expectCode(() => c.recruitment.saveJob({ title: "x", openings: 0 }), "VALIDATION");
    const offer = c.recruitment.candidates().find((candidate) => candidate.stage === "offer")!;
    expectCode(() => c.recruitment.hire(offer.id, { joiningDate: "not-a-date" }), "VALIDATION");
    const applied = c.recruitment.candidates().find((candidate) => candidate.stage === "applied")!;
    expectCode(() => c.recruitment.updateCandidate(applied.id, { rating: 6 }), "VALIDATION");
    expectCode(() => c.recruitment.moveCandidate(applied.id, "unknown" as never), "VALIDATION");

    c.auth.logout();
    as("hr@acme.test");
    expectCode(() => c.lifecycle.addTask({ userId: "", kind: "onboarding", title: "x", owner: "invalid" } as never), "VALIDATION");
    c.auth.logout();
    as("employee@acme.test");
    expectCode(() => c.lifecycle.resign({ lastWorkingDay: today(), reason: "Future last day" }), "VALIDATION");
  });

  it("validates platform plans and company onboarding inputs", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");

    expectCode(() => c.platform.createPlan({ name: "x", pricePerEmployee: -1, seatLimit: 0, modules: [] }), "VALIDATION");
    expectCode(() => c.platform.createCompany({
      name: "x", contactEmail: "bad", template: "custom", planId: "missing", adminName: "x", adminEmail: "bad",
    }), "VALIDATION");
  });
});
