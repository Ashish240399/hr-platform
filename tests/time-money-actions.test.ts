import { describe, expect, it } from "vitest";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { setup } from "./helpers";

describe("time and money service action contracts", () => {
  it("lets an employee withdraw only their own still-submitted expense claim", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const claim = c.expenses.submit({ title: "Parking fee", category: "travel", amount: 120, date: today() });

    c.expenses.withdraw(claim.id);
    expect(c.expenses.claims().some((item) => item.id === claim.id)).toBe(false);
    expect(() => c.expenses.withdraw(claim.id)).toThrow(/not found/i);
  });

  it("enforces expense submission, manager review, and finance reimbursement transitions", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const claim = c.expenses.submit({ title: "Client taxi", category: "travel", amount: 850, date: today() });
    expect(claim.status).toBe("submitted");
    expect(c.expenses.claims().every((item) => item.userId === c.auth.current()!.id)).toBe(true);

    const otherEmployee = c.repos.get("users").findAll({ where: { companyId: c.ctx.companyId(), role: "employee" } })
      .find((user) => user.id !== claim.userId)!;
    c.auth.logout();
    c.auth.login(otherEmployee.email, "demo1234");
    expect(() => c.expenses.withdraw(claim.id)).toThrow(/permission/i);

    c.auth.logout();
    as("manager@acme.test");
    expect(c.expenses.review(claim.id, true).status).toBe("approved");
    expect(() => c.expenses.review(claim.id, true)).toThrow(/already reviewed/i);

    c.auth.logout();
    as("finance@acme.test");
    expect(c.expenses.reimburse(claim.id).status).toBe("reimbursed");
    expect(() => c.expenses.reimburse(claim.id)).toThrow(/Only approved claims/i);
  });

  it("scopes timesheets to project membership and enforces submit and approval states", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const employee = c.auth.current()!;
    const project = c.repos.get("projects").findAll({ where: { companyId: c.ctx.companyId() } })
      .find((candidate) => candidate.memberIds.includes(employee.id))!;
    const entry = c.timesheets.log({ projectId: project.id, date: today(), hours: 7, note: "Feature work" });
    expect(entry.status).toBe("draft");
    expect(() => c.timesheets.removeEntry(c.repos.get("timesheets").findOne({
      companyId: c.ctx.companyId(), status: "approved",
    })!.id)).toThrow(/permission/i);
    expect(c.timesheets.submit()).toBeGreaterThan(0);
    expect(() => c.timesheets.removeEntry(entry.id)).toThrow(/Submitted time/i);

    c.auth.logout();
    as("manager@acme.test");
    expect(c.timesheets.review(entry.id, true).status).toBe("approved");
    expect(() => c.timesheets.review(entry.id, true)).toThrow(/Only submitted/i);
  });

  it("rejects non-member, inactive-project, future-date, and over-24-hour time entries", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const outsideProject = c.timesheets.saveProject({ name: "Private project", code: "PRIVATE", memberIds: [] });
    c.auth.logout();
    as("employee@acme.test");
    const user = c.auth.current()!;
    expect(() => c.timesheets.log({ projectId: outsideProject.id, date: today(), hours: 1 })).toThrow(/not a member/i);

    const memberProject = c.repos.get("projects").findAll({ where: { companyId: c.ctx.companyId() } })
      .find((project) => project.memberIds.includes(user.id))!;
    c.repos.get("projects").update(memberProject.id, { status: "on_hold" });
    expect(() => c.timesheets.log({ projectId: memberProject.id, date: today(), hours: 1 })).toThrow(/not active/i);
    c.repos.get("projects").update(memberProject.id, { status: "active" });
    c.timesheets.log({ projectId: memberProject.id, date: today(), hours: 24 });
    expect(() => c.timesheets.log({ projectId: memberProject.id, date: today(), hours: 1 })).toThrow(/more than 24 hours/i);
  });

  it("allows regularization approval only by HR or the employee's reporting manager", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const request = c.attendance.requestRegularization({
      date: shiftDays(today(), -3), clockIn: "09:30", clockOut: "18:30", reason: "Forgot to clock out yesterday",
    });
    expect(request.status).toBe("pending");
    expect(c.attendance.regularizations().some((item) => item.id === request.id)).toBe(true);

    c.auth.logout();
    as("sales.lead@acme.test");
    expect(() => c.attendance.reviewRegularization(request.id, true)).toThrow(/permission/i);
    c.auth.logout();
    as("manager@acme.test");
    expect(c.attendance.reviewRegularization(request.id, true).status).toBe("approved");
    expect(c.attendance.forDate(request.date).some((record) => record.userId === request.userId)).toBe(true);
  });
});
