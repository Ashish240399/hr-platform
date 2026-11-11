import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "@/core/infrastructure/csv";
import { shiftDays, today, weekday } from "@/core/infrastructure/dates";
import { computeSalary, computeTax } from "@/core/services/money";
import { deriveAttendanceStatus, distanceMeters } from "@/core/services/time";
import { setup } from "./helpers";

/** A working day `n` days from now (skips weekends). */
function workday(n: number) {
  let d = shiftDays(today(), n);
  while (weekday(d) === 0 || weekday(d) === 6) d = shiftDays(d, 1);
  return d;
}
/** The most recent Saturday or Sunday before today. */
function lastWeekendDay() {
  let d = shiftDays(today(), -1);
  while (weekday(d) !== 0 && weekday(d) !== 6) d = shiftDays(d, -1);
  return d;
}

describe("Passwords & sessions", () => {
  it("stores scrypt hashes and upgrades legacy plaintext on sign-in", () => {
    const { c, as } = setup();
    const hr = as("hr@acme.test");
    expect(c.repos.get("users").findById(hr.id)!.password).toMatch(/^scrypt\$/);
    c.repos.get("users").update(hr.id, { password: "legacy-plain" });
    c.auth.login("hr@acme.test", "legacy-plain");
    expect(c.repos.get("users").findById(hr.id)!.password).toMatch(/^scrypt\$/);
  });

  it("changing the password signs out older sessions", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const stale = c.store.get("session")!;
    c.auth.changePassword("demo1234", "a-brand-new-one");
    expect(c.auth.current()).toBeDefined();
    c.store.set("session", stale);
    expect(c.auth.current()).toBeUndefined();
  });

  it("emails a single-use reset link and never reveals unknown emails", () => {
    const { c } = setup();
    expect(c.auth.requestPasswordReset("nobody@nowhere.test")).toEqual({ sent: true });
    c.auth.requestPasswordReset("employee@acme.test");
    const mail = c.repos.get("outbox").findAll().find((m) => m.to === "employee@acme.test")!;
    const token = decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)![1]);
    c.auth.resetPassword(token, "reset-pass-123");
    expect(() => c.auth.resetPassword(token, "another-pass-1")).toThrow(/invalid or has expired/);
    expect(c.auth.login("employee@acme.test", "reset-pass-123").email).toBe("employee@acme.test");
  });
});

describe("Approval chains & delegation", () => {
  it("routes leave through manager then HR", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    c.workspace.updateSettings({ ...c.ctx.company()!.settings, approvalFlows: { leave: ["manager", "hr_admin"] } });
    as("employee@acme.test");
    const cl = c.leave.types().find((t) => t.code === "CL")!;
    const d = workday(21);
    const req = c.leave.apply({ leaveTypeId: cl.id, from: d, to: d, reason: "Family event" });
    as("manager@acme.test");
    expect(c.leave.requests().find((r) => r.id === req.id)!.awaitingMe).toBe(true);
    const step1 = c.leave.review(req.id, true);
    expect(step1.status).toBe("pending");
    expect(step1.approval!.current).toBe(1);
    expect(() => c.leave.review(req.id, true)).toThrow(/permission/i);
    as("hr@acme.test");
    expect(c.leave.review(req.id, true).status).toBe("approved");
  });

  it("lets a delegate approve while the manager is away", () => {
    const { c, as } = setup();
    const finance = as("finance@acme.test");
    as("manager@acme.test");
    c.employees.setDelegation({ toUserId: finance.id, from: today(), to: shiftDays(today(), 3) });
    as("employee@acme.test");
    const cl = c.leave.types().find((t) => t.code === "CL")!;
    const d = workday(22);
    const req = c.leave.apply({ leaveTypeId: cl.id, from: d, to: d, reason: "Doctor visit" });
    as("finance@acme.test");
    expect(c.employees.isManagerOfAnyone()).toBe(true);
    expect(c.leave.requests().find((r) => r.id === req.id)?.awaitingMe).toBe(true);
    expect(c.leave.review(req.id, true).status).toBe("approved");
  });
});

describe("Leave rules", () => {
  it("accrues monthly and pro-rates joiners", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const type = c.leave.saveType({ name: "Monthly test", code: "MT", annualQuota: 12, paid: true, carryForward: false, accrual: "monthly", prorate: true });
    const months = Number(today().slice(5, 7));
    const me = c.auth.current()!;
    expect(c.leave.balances(me.id).find((b) => b.type.id === type.id)!.accrued).toBe(months);
  });

  it("enforces max days per request and notice", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const t = c.leave.saveType({ name: "Short", code: "SH", annualQuota: 10, paid: true, carryForward: false, maxDaysPerRequest: 1, minNoticeDays: 3 });
    as("employee@acme.test");
    expect(() => c.leave.apply({ leaveTypeId: t.id, from: workday(10), to: shiftDays(workday(10), 3), reason: "Trip" })).toThrow(/at most 1/);
    const soon = workday(0) === today() ? today() : workday(0);
    expect(() => c.leave.apply({ leaveTypeId: t.id, from: soon, to: soon, reason: "Now" })).toThrow(/in advance/);
  });

  it("credits comp-off for a worked weekend after approval", () => {
    const { c, as } = setup();
    const emp = as("employee@acme.test");
    const day = lastWeekendDay();
    as("hr@acme.test");
    c.attendance.adminMark(emp.id, day, "present", "Release support");
    as("employee@acme.test");
    expect(() => c.leave.requestCompOff({ workedOn: workday(1) > today() ? shiftDays(lastWeekendDay(), -2) : today(), reason: "Weekday work" })).toThrow();
    const claim = c.leave.requestCompOff({ workedOn: day, reason: "Production release support" });
    as("manager@acme.test");
    c.leave.reviewCompOff(claim.id, true);
    as("employee@acme.test");
    const co = c.leave.balances().find((b) => b.type.isCompOff)!;
    expect(co.available).toBe(day.slice(0, 4) === today().slice(0, 4) ? 1 : 0);
  });
});

describe("Attendance", () => {
  it("handles night shifts and overtime", () => {
    const night = { shiftStart: "21:00", shiftEnd: "06:00", graceMinutes: 15 };
    expect(deriveAttendanceStatus(night, "21:10").status).toBe("present");
    expect(deriveAttendanceStatus(night, "21:40").status).toBe("late");
    expect(deriveAttendanceStatus(night, "20:30").status).toBe("present");
    const full = deriveAttendanceStatus(night, "21:00", "07:00");
    expect(full.workMinutes).toBe(600);
    expect(full.overtimeMinutes).toBe(60);
  });

  it("blocks web clock-in outside the location geo-fence", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const pune = c.organization.locations().find((l) => l.name === "Pune Office")!;
    const emp = c.employees.directory().find((u) => u.email === "employee@acme.test")!;
    c.employees.update(emp.id, { locationId: pune.id });
    as("employee@acme.test");
    if (c.attendance.todayRecord()) return; // seeded data may already contain today
    expect(() => c.attendance.clockIn(undefined, { latitude: 12.97, longitude: 77.59 })).toThrow(/m from Pune Office/);
    expect(() => c.attendance.clockIn()).toThrow(/needs your location/);
    expect(c.attendance.clockIn(undefined, { latitude: pune.latitude!, longitude: pune.longitude! }).status).toBeDefined();
    expect(distanceMeters({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 })).toBeGreaterThan(110_000);
  });
});

describe("Payroll", () => {
  it("applies ESI below the wage limit and compares tax regimes", () => {
    const low = computeSalary(240_000, 30, 30);
    expect(low.deductions.some((d) => d.label === "ESI")).toBe(true);
    expect(low.employerContributions.some((d) => d.label === "Employer ESI")).toBe(true);
    const old = computeTax(1_500_000, { regime: "old", section80C: 150_000, section80D: 25_000, rentPaid: 240_000 });
    expect(old.deductions).toBe(175_000);
    expect(old.hraExemption).toBeGreaterThan(0);
    expect(computeTax(1_500_000, { regime: "new" }).tax).toBeGreaterThan(0);
  });

  it("recovers loan EMIs and pays approved claims through payroll", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const month = today().slice(0, 7);
    const loan = c.payroll.requestLoan({ kind: "advance", amount: 20_000, emi: 5_000, startMonth: month, reason: "Medical expenses" });
    const claim = c.expenses.submit({ title: "Client lunch", category: "meals", amount: 900, date: today() });
    as("manager@acme.test");
    c.expenses.review(claim.id, true);
    as("finance@acme.test");
    c.payroll.reviewLoan(loan.id, true);
    for (const r of c.payroll.runs().filter((r) => r.month === month)) if (r.status === "locked") c.payroll.markPaid(r.id);
    const existing = c.payroll.runs().find((r) => r.month === month);
    if (existing && existing.status !== "paid") c.payroll.removeRun(existing.id);
    if (c.payroll.runs().some((r) => r.month === month)) return;
    const run = c.payroll.createRun(month);
    const emp = c.employees.directory().find((u) => u.email === "employee@acme.test")!;
    const slip = c.payroll.runPayslips(run.id).find((p) => p.userId === emp.id)!;
    expect(slip.deductions.find((d) => d.label === "Salary advance EMI")!.amount).toBe(5_000);
    expect(slip.earnings.find((e) => e.label === "Expense reimbursement")!.amount).toBe(900);
    c.payroll.lock(run.id);
    c.payroll.markPaid(run.id);
    expect(c.expenses.claims().find((x) => x.id === claim.id)!.status).toBe("reimbursed");
    expect(c.payroll.loans().find((l) => l.id === loan.id)!.recovered).toBe(5_000);
  });

  it("computes a full & final settlement with notice shortfall", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const sep = c.lifecycle.resign({ lastWorkingDay: shiftDays(today(), 10), reason: "Relocating to another city" });
    as("hr@acme.test");
    c.lifecycle.review(sep.id, true);
    const f = c.payroll.computeSettlement(sep.id);
    expect(f.lines.some((l) => l.label.startsWith("Notice shortfall") && l.amount < 0)).toBe(true);
    const draft = c.payroll.draftSettlement(sep.id);
    expect(c.payroll.approveSettlement(draft.id).status).toBe("approved");
  });
});

describe("Import & CSV", () => {
  it("escapes formula cells and round-trips quotes", () => {
    const csv = toCsv(["a", "b"], [["=SUM(1)", 'x,"y"']]);
    expect(csv).toContain("'=SUM(1)");
    expect(parseCsv(csv)[1]).toEqual(["'=SUM(1)", 'x,"y"']);
  });

  it("imports valid rows and reports bad ones", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const csv = "name,email,role,department,manager_email\nAsha Verma,asha.import@acme.test,employee,ENG,manager@acme.test\nNo Email,,employee,,\nBad Dept,bad.dept@acme.test,employee,Nowhere,";
    const r = c.employees.importCsv(csv);
    expect(r.created.map((x) => x.email)).toEqual(["asha.import@acme.test"]);
    expect(r.errors.map((e) => e.row)).toEqual([3, 4]);
    const asha = c.employees.directory().find((u) => u.email === "asha.import@acme.test")!;
    expect(c.employees.profile(asha.managerId!).email).toBe("manager@acme.test");
    expect(c.employees.timeline(asha.id)[0].type).toBe("joined");
  });
});

describe("Documents", () => {
  it("generates a letter from a template and requires the exact name to sign", () => {
    const { c, as } = setup();
    const emp = as("employee@acme.test");
    as("hr@acme.test");
    const doc = c.documents.generateLetter("builtin:appointment", emp.id);
    expect(doc.body).toContain(emp.name);
    expect(doc.body).not.toContain("{{");
    as("employee@acme.test");
    expect(() => c.documents.sign(doc.id, "Someone Else")).toThrow(/exactly/);
    expect(c.documents.sign(doc.id, emp.name).signatures).toHaveLength(1);
  });
});

describe("Talent", () => {
  it("schedules interviews, emails invites and completes on scorecards", () => {
    const { c, as } = setup();
    const manager = as("manager@acme.test");
    as("recruiter@acme.test");
    const job = c.recruitment.jobs().find((j) => j.status === "open")!;
    const cand = c.recruitment.addCandidate({ jobId: job.id, name: "Kiran Rao", email: "kiran.rao@example.com" });
    const when = `${shiftDays(today(), 3)}T11:00`;
    const i = c.recruitment.scheduleInterview({ candidateId: cand.id, interviewerIds: [manager.id], scheduledAt: when, round: "Technical" });
    expect(c.repos.get("outbox").findAll().some((m) => m.to === "kiran.rao@example.com")).toBe(true);
    expect(c.recruitment.candidates().find((x) => x.id === cand.id)!.stage).toBe("interview");
    as("manager@acme.test");
    const done = c.recruitment.submitScorecard(i.id, { rating: 4, recommendation: "yes", notes: "Strong fundamentals and clear communication" });
    expect(done.status).toBe("completed");
  });

  it("runs 1:1s and anonymous 360 feedback", () => {
    const { c, as } = setup();
    const emp = as("employee@acme.test");
    const fin = as("finance@acme.test");
    as("manager@acme.test");
    const m = c.performance.scheduleOneOnOne({ userId: emp.id, date: today(), agenda: "Quarter goals" });
    as("employee@acme.test");
    c.performance.updateOneOnOne(m.id, { actionItems: [{ text: "Share design doc", done: false }] });
    const [req] = c.performance.requestFeedback({ subjectId: emp.id, reviewerIds: [fin.id], anonymous: true });
    as("finance@acme.test");
    c.performance.giveFeedback(req.id, { rating: 5, strengths: "Very helpful in reviews", improvements: "Could document decisions more" });
    as("employee@acme.test");
    const mine = c.performance.feedbackAbout(emp.id);
    expect(mine[0].reviewerId).toBe("");
    as("manager@acme.test");
    expect(c.performance.feedbackAbout(emp.id)[0].reviewerId).toBe(fin.id);
  });
});

describe("Daily jobs", () => {
  it("runs once per day and sends birthday wishes", () => {
    const { c, as } = setup();
    const emp = as("employee@acme.test");
    c.repos.get("users").update(emp.id, { dateOfBirth: `1995-${today().slice(5)}` });
    const first = c.dailyJobs.run();
    expect(first.skipped).toBe(false);
    expect(c.repos.get("notifications").findAll().some((n) => n.userId === emp.id && n.title.startsWith("Happy birthday"))).toBe(true);
    expect(c.dailyJobs.run().skipped).toBe(true);
  });
});
