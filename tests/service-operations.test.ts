import { describe, expect, it } from "vitest";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { setup } from "./helpers";

describe("service operation contracts", () => {
  it("covers employee administration, organization CRUD, and workspace notification ownership", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const hr = c.auth.current()!;
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;

    expect(c.employees.seats().limit).toBeGreaterThan(c.employees.seats().used);
    expect(c.employees.orgChart().flatMap((node) => [node.user.id, ...node.reports.map((report) => report.user.id)])).toContain(hr.id);
    expect(c.employees.isManagerOfAnyone()).toBe(true);
    expect(() => c.employees.update(hr.id, { role: "manager" })).toThrow(/at least one HR admin/i);
    const temporaryPassword = c.employees.resetPassword(employee.id);
    expect(temporaryPassword).toHaveLength(10);
    expect(c.repos.get("users").findById(employee.id)?.mustChangePassword).toBe(true);

    const department = c.organization.saveDepartment({ name: "Test Department", code: "TEST" });
    expect(c.organization.departments().some((item) => item.id === department.id)).toBe(true);
    expect(() => c.organization.removeDepartment(employee.departmentId!)).toThrow(/Move employees/i);
    c.organization.saveDepartment({ name: "Updated Test Department", code: "TEST2" }, department.id);
    c.organization.removeDepartment(department.id);

    const designation = c.organization.saveDesignation({ name: "Temporary Level", level: 20 });
    expect(c.organization.designations().some((item) => item.id === designation.id)).toBe(true);
    c.organization.removeDesignation(designation.id);
    const location = c.organization.saveLocation({ name: "Temporary Office", city: "Pune", country: "India" });
    expect(c.organization.locations().some((item) => item.id === location.id)).toBe(true);
    c.organization.removeLocation(location.id);

    const other = c.repos.get("users").findOne({ email: "manager@acme.test" })!;
    c.repos.get("notifications").create({ companyId: c.ctx.companyId(), userId: other.id, title: "Other user", body: "Keep unread", read: false });
    expect(c.workspace.company().id).toBe(c.ctx.companyId());
    c.workspace.markNotificationsRead();
    expect(c.workspace.notifications().every((notification) => notification.read)).toBe(true);
    expect(c.repos.get("notifications").findAll({ where: { companyId: c.ctx.companyId(), userId: other.id } }).some((notification) => !notification.read)).toBe(true);

    c.auth.logout();
    c.auth.login(employee.email, temporaryPassword);
    expect(c.employees.isManagerOfAnyone()).toBe(false);
    expect(() => c.organization.saveLocation({ name: "Nope", city: "Pune", country: "India" })).toThrow(/HR admins/i);
    expect(c.workspace.notifications().every((notification) => notification.userId === employee.id)).toBe(true);
  });

  it("covers attendance day state, HR marking, and leave archival/cancellation", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    expect(c.attendance.todayRecord()).toBeUndefined();
    expect(() => c.attendance.clockOut()).toThrow(/Clock in first/i);
    const clockedIn = c.attendance.clockIn("At the office");
    expect(c.attendance.todayRecord()?.id).toBe(clockedIn.id);
    expect(c.attendance.clockOut().clockOut).toBeDefined();
    expect(() => c.attendance.clockOut()).toThrow(/already clocked out/i);

    const pending = c.repos.get("leaveRequests").findOne({ companyId: c.ctx.companyId(), userId: c.auth.current()!.id, status: "pending" })!;
    expect(c.leave.cancel(pending.id).status).toBe("cancelled");
    expect(() => c.leave.cancel(pending.id)).toThrow(/already closed/i);
    expect(c.leave.onLeave().every((request) => request.status === "approved")).toBe(true);

    c.auth.logout();
    as("hr@acme.test");
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const marked = c.attendance.adminMark(employee.id, shiftDays(today(), -1), "absent", "Approved absence");
    expect(marked.source).toBe("admin");
    expect(c.attendance.adminMark(employee.id, shiftDays(today(), -1), "late").status).toBe("late");
    expect(() => c.attendance.adminMark("foreign-user", today(), "present")).toThrow(/Employee not found/i);

    const leaveWithHistory = c.leave.types().find((type) => c.repos.get("leaveRequests").count({ leaveTypeId: type.id }) > 0)!;
    c.leave.removeType(leaveWithHistory.id);
    expect(c.leave.types().some((type) => type.id === leaveWithHistory.id)).toBe(false);
    expect(c.leave.types(true).some((type) => type.id === leaveWithHistory.id && type.archived)).toBe(true);
    const leaveWithoutHistory = c.leave.saveType({ name: "Disposable", code: "DISP", annualQuota: 0, paid: false, carryForward: false });
    c.leave.removeType(leaveWithoutHistory.id);
    expect(c.leave.types(true).some((type) => type.id === leaveWithoutHistory.id)).toBe(false);
    const holiday = c.leave.saveHoliday({ name: "Temporary Holiday", date: shiftDays(today(), 120), optional: true });
    expect(c.leave.holidays(holiday.date.slice(0, 4)).some((item) => item.id === holiday.id)).toBe(true);
    c.leave.removeHoliday(holiday.id);
    expect(c.leave.holidays(holiday.date.slice(0, 4)).some((item) => item.id === holiday.id)).toBe(false);
  });

  it("covers timesheet project deletion, entry ranges, and no-op submissions", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const emptyProject = c.timesheets.saveProject({ name: "Unused project", code: "UNUSED", memberIds: [] });
    expect(c.timesheets.projects().some((project) => project.id === emptyProject.id)).toBe(true);
    c.timesheets.removeProject(emptyProject.id);
    expect(c.timesheets.projects().some((project) => project.id === emptyProject.id)).toBe(false);
    const usedProject = c.repos.get("projects").findOne({ companyId: c.ctx.companyId() })!;
    expect(() => c.timesheets.removeProject(usedProject.id)).toThrow(/logged time/i);

    c.auth.logout();
    as("employee@acme.test");
    const actor = c.auth.current()!;
    const project = c.repos.get("projects").findAll({ where: { companyId: actor.companyId } }).find((item) => item.memberIds.includes(actor.id))!;
    const entry = c.timesheets.log({ projectId: project.id, date: today(), hours: 1 });
    expect(c.timesheets.entries({ from: today(), to: today() }).some((item) => item.id === entry.id)).toBe(true);
    expect(c.timesheets.entries({ from: shiftDays(today(), -30), to: shiftDays(today(), -20) }).some((item) => item.id === entry.id)).toBe(false);
    c.timesheets.removeEntry(entry.id);
    expect(c.timesheets.entries().some((item) => item.id === entry.id)).toBe(false);
    expect(c.timesheets.submit()).toBeGreaterThanOrEqual(0);
  });

  it("covers payroll detail reads, recalculation, paid state, and draft cleanup", () => {
    const { c, as } = setup();
    as("finance@acme.test");
    expect(c.payroll.canManage()).toBe(true);
    const month = today().slice(0, 7);
    const created = c.payroll.createRun(month);
    expect(c.payroll.run(created.id).id).toBe(created.id);
    expect(c.payroll.runPayslips(created.id).every((slip) => slip.runId === created.id)).toBe(true);
    expect(c.payroll.process(created.id).status).toBe("processed");
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    expect(c.payroll.structure(employee.id)?.gross).toBeGreaterThan(0);
    expect(c.payroll.markPaid(c.payroll.lock(created.id).id).status).toBe("paid");
    expect(() => c.payroll.unlock(created.id, "Correct payroll")).toThrow(/HR admin/i);

    c.auth.logout();
    as("hr@acme.test");
    expect(() => c.payroll.unlock(created.id, "Correct payroll")).toThrow(/locked, unpaid/i);

    const removable = c.payroll.createRun("2024-01");
    c.payroll.removeRun(removable.id);
    expect(() => c.payroll.run(removable.id)).toThrow(/not found/i);

    c.auth.logout();
    as("employee@acme.test");
    expect(c.payroll.canManage()).toBe(false);
    expect(() => c.payroll.run(created.id)).toThrow(/Payroll admins/i);
  });

  it("covers plan archive rules and platform tenant update/delete operations", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    const plan = c.platform.createPlan({ name: "Disposable Plan", pricePerEmployee: 1, seatLimit: 10, modules: ["dashboard"] });
    expect(c.platform.plan(plan.id).id).toBe(plan.id);
    expect(c.platform.updatePlan(plan.id, { description: "Updated description" }).description).toBe("Updated description");
    expect(c.platform.setPlanModule(plan.id, "recognition", true).modules).toContain("recognition");
    c.platform.archivePlan(plan.id);
    expect(c.platform.plans().some((item) => item.id === plan.id)).toBe(false);
    expect(c.platform.plans(true).some((item) => item.id === plan.id && item.archived)).toBe(true);

    const { company, admin } = c.platform.createCompany({
      name: "Disposable Tenant", contactEmail: "ops@disposable.test", template: "startup", planId: "starter",
      adminName: "Temp Admin", adminEmail: "admin@disposable.test",
    });
    expect(c.platform.company(company.id).id).toBe(company.id);
    expect(c.platform.metrics(company).employees).toBe(1);
    expect(c.platform.updateCompany(company.id, { name: "Updated Tenant" }).name).toBe("Updated Tenant");
    c.platform.deleteCompany(company.id);
    expect(c.repos.get("companies").findById(company.id)).toBeUndefined();
    expect(c.repos.get("users").findById(admin.id)).toBeUndefined();
  });
});
