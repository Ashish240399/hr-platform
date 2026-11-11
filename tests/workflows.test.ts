import { describe, expect, it } from "vitest";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { computeSalary, estimateAnnualTax } from "@/core/services/money";
import { deriveAttendanceStatus } from "@/core/services/time";
import { DEFAULT_SETTINGS } from "@/core/services/platform";
import { setup } from "./helpers";

const probe = setup();
probe.as("hr@acme.test");
/** A working day (not a weekly off or holiday) at least `offset` days ahead. */
function nextWorkday(offset: number) {
  let d = shiftDays(today(), offset);
  while (probe.c.leave.countDays(d, d) === 0) d = shiftDays(d, 1);
  return d;
}

describe("Leave", () => {
  it("apply → manager approves → balance drops", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const cl = c.leave.types().find((t) => t.code === "CL")!;
    const before = c.leave.balances().find((b) => b.type.id === cl.id)!.available;
    const day = nextWorkday(30);
    const req = c.leave.apply({ leaveTypeId: cl.id, from: day, to: day, reason: "Errand" });
    expect(c.leave.balances().find((b) => b.type.id === cl.id)!.available).toBe(before - 1);
    expect(() => c.leave.review(req.id, true)).toThrow(); // cannot approve own
    c.auth.logout();
    as("manager@acme.test");
    expect(c.leave.review(req.id, true).status).toBe("approved");
  });

  it("rejects overlapping and over-balance requests", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const sl = c.leave.types().find((t) => t.code === "SL")!;
    const day = nextWorkday(45);
    c.leave.apply({ leaveTypeId: sl.id, from: day, to: day, reason: "Checkup" });
    expect(() => c.leave.apply({ leaveTypeId: sl.id, from: day, to: day, reason: "Again" })).toThrow(/already have leave/);
    expect(() => c.leave.apply({ leaveTypeId: sl.id, from: nextWorkday(60), to: shiftDays(nextWorkday(60), 30), reason: "Long" })).toThrow(/available/);
  });
});

describe("Attendance", () => {
  it("derives late and half-day", () => {
    expect(deriveAttendanceStatus(DEFAULT_SETTINGS, "09:30").status).toBe("present");
    expect(deriveAttendanceStatus(DEFAULT_SETTINGS, "10:00").status).toBe("late");
    expect(deriveAttendanceStatus(DEFAULT_SETTINGS, "09:30", "12:00").status).toBe("half_day");
  });

  it("clock in once per day", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    c.attendance.clockIn();
    expect(() => c.attendance.clockIn()).toThrow(/already/);
  });
});

describe("Payroll", () => {
  it("computes a salary breakdown that adds up", () => {
    const s = computeSalary(1_200_000, 30, 30);
    expect(s.gross).toBe(100_000);
    expect(s.net).toBe(s.gross - s.totalDeductions);
    expect(s.deductions.find((d) => d.label === "Provident Fund")!.amount).toBe(1800);
    expect(estimateAnnualTax(1_000_000)).toBe(0);
    expect(estimateAnnualTax(2_000_000)).toBeGreaterThan(0);
  });

  it("process → lock → payslip visible → unlock needs a reason", () => {
    const { c, as } = setup();
    as("finance@acme.test");
    const month = today().slice(0, 7);
    const run = c.payroll.createRun(month);
    expect(run.status).toBe("processed");
    expect(run.employeeCount).toBeGreaterThan(0);
    c.payroll.lock(run.id);
    expect(() => c.payroll.process(run.id)).toThrow(/locked/);
    expect(() => c.payroll.unlock(run.id, "typo fix")).toThrow(/HR admin/);
    c.auth.logout();
    as("employee@acme.test");
    expect(c.payroll.myPayslips().some((p) => p.month === month)).toBe(true);
    expect(() => c.payroll.runs()).toThrow();
    c.auth.logout();
    as("hr@acme.test");
    expect(() => c.payroll.unlock(run.id, "")).toThrow(/reason/);
    expect(c.payroll.unlock(run.id, "Correct bonus").status).toBe("processed");
    expect(c.audit.entries().some((e) => e.action === "payroll.unlock")).toBe(true);
  });
});

describe("Hiring and exit", () => {
  it("hires an offered candidate into an employee", () => {
    const { c, as } = setup();
    as("recruiter@acme.test");
    const offer = c.recruitment.candidates().find((x) => x.stage === "offer")!;
    const { candidate, temporaryPassword } = c.recruitment.hire(offer.id, { joiningDate: shiftDays(today(), 14) });
    expect(candidate.stage).toBe("hired");
    expect(temporaryPassword).toHaveLength(12);
  });

  it("exit cannot complete while assets or tasks are open", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const sep = c.lifecycle.separations().find((s) => s.status === "pending")!;
    c.lifecycle.review(sep.id, true);
    expect(() => c.lifecycle.complete(sep.id)).toThrow(/exit task/);
    for (const t of c.lifecycle.tasks("offboarding").filter((t) => t.userId === sep.userId)) c.lifecycle.toggle(t.id);
    for (const a of c.assets.assets().filter((a) => a.assignedTo === sep.userId)) c.assets.returnAsset(a.id);
    expect(c.lifecycle.complete(sep.id).status).toBe("completed");
  });
});
