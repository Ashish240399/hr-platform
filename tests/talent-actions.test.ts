import { describe, expect, it } from "vitest";
import { shiftDays, today } from "@/core/infrastructure/dates";
import { setup } from "./helpers";

describe("talent service action contracts", () => {
  it("covers goal deletion, cycle listing/removal, and recognition leaderboard reads", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const goal = c.performance.saveGoal({ title: "Temporary goal", dueDate: shiftDays(today(), 14) });
    c.performance.removeGoal(goal.id);
    expect(c.performance.goals().some((item) => item.id === goal.id)).toBe(false);
    expect(c.recognition.wall().length).toBeGreaterThan(0);
    expect(c.recognition.leaderboard().length).toBeGreaterThan(0);

    c.auth.logout();
    as("hr@acme.test");
    const draft = c.performance.createCycle({ name: "Draft review", periodStart: today(), periodEnd: shiftDays(today(), 20) });
    expect(c.performance.cycles().some((cycle) => cycle.id === draft.id && cycle.status === "draft")).toBe(true);
    c.performance.removeCycle(draft.id);
    expect(c.performance.cycles().some((cycle) => cycle.id === draft.id)).toBe(false);

    c.auth.logout();
    as("employee@acme.test");
    expect(c.performance.cycles().some((cycle) => cycle.id === draft.id)).toBe(false);
  });

  it("scopes goals to self and reports and clamps progress to the supported range", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const employee = c.auth.current()!;
    const managerGoal = c.repos.get("goals").findOne({ companyId: employee.companyId, userId: c.repos.get("users").findOne({ email: "manager@acme.test" })!.id })!;
    const employeeGoal = c.repos.get("goals").findOne({ companyId: employee.companyId, userId: employee.id })!;

    expect(() => c.performance.setProgress(managerGoal.id, 55)).toThrow(/permission/i);
    const ownGoal = c.performance.saveGoal({ title: "Finish onboarding", dueDate: shiftDays(today(), 14) });
    expect(ownGoal.userId).toBe(employee.id);
    expect(c.performance.setProgress(ownGoal.id, 120).progress).toBe(100);
    expect(c.performance.setProgress(ownGoal.id, -10).progress).toBe(0);

    c.auth.logout();
    as("manager@acme.test");
    expect(c.performance.setProgress(employeeGoal.id, 55).progress).toBe(55);
    expect(c.performance.setProgress(managerGoal.id, 50).progress).toBe(50);
  });

  it("runs self and manager reviews, hides unpublished manager ratings, then publishes results", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const start = today();
    const end = shiftDays(start, 90);
    const cycle = c.performance.createCycle({ name: "Quarterly review", periodStart: start, periodEnd: end });
    c.performance.startCycle(cycle.id);
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const employeeReview = c.repos.get("reviews").findOne({ cycleId: cycle.id, userId: employee.id })!;

    c.auth.logout();
    as("employee@acme.test");
    const selfReview = c.performance.submitSelf(employeeReview.id, { rating: 4, comment: "Delivered the planned work and helped the team." });
    expect(selfReview.status).toBe("pending_manager");
    expect(c.performance.reviews(cycle.id).find((r) => r.id === employeeReview.id)).toMatchObject({
      managerRating: undefined, managerComment: undefined, finalRating: undefined,
    });
    expect(() => c.performance.submitSelf(employeeReview.id, { rating: 4, comment: "Duplicate submission should fail." })).toThrow(/already submitted/i);

    c.auth.logout();
    as("manager@acme.test");
    expect(c.performance.submitManager(employeeReview.id, { rating: 5, comment: "Strong ownership and consistent delivery." }).status).toBe("completed");

    c.auth.logout();
    as("hr@acme.test");
    c.performance.closeCycle(cycle.id);
    expect(c.performance.publishCycle(cycle.id).status).toBe("published");

    c.auth.logout();
    as("employee@acme.test");
    expect(c.performance.reviews(cycle.id).find((r) => r.id === employeeReview.id)).toMatchObject({
      managerRating: 5, finalRating: 5, status: "published",
    });
  });

  it("prevents a manager from reviewing an employee outside their reporting tree", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const cycle = c.performance.createCycle({ name: "Team review", periodStart: today(), periodEnd: shiftDays(today(), 30) });
    c.performance.startCycle(cycle.id);
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const review = c.repos.get("reviews").findOne({ cycleId: cycle.id, userId: employee.id })!;
    c.repos.get("reviews").update(review.id, { status: "pending_manager" });

    c.auth.logout();
    as("sales.lead@acme.test");
    expect(() => c.performance.submitManager(review.id, { rating: 3, comment: "This review should be unauthorized." })).toThrow(/permission/i);
  });

  it("covers recruiter candidate CRUD and opening deletion rules", () => {
    const { c, as } = setup();
    as("recruiter@acme.test");
    expect(c.recruitment.canManage()).toBe(true);
    const job = c.recruitment.jobs().find((opening) => opening.status === "open")!;
    const candidate = c.recruitment.addCandidate({
      jobId: job.id, name: "New Candidate", email: "new.candidate@external.test", source: "referral",
    });
    expect(candidate.stage).toBe("applied");
    expect(c.recruitment.updateCandidate(candidate.id, { rating: 5, notes: "Strong interview." })).toMatchObject({ rating: 5, notes: "Strong interview." });
    expect(c.recruitment.moveCandidate(candidate.id, "screening").stage).toBe("screening");
    expect(c.recruitment.candidates(job.id).some((item) => item.id === candidate.id)).toBe(true);
    expect(() => c.recruitment.removeJob(job.id)).toThrow(/has candidates/i);

    const emptyJob = c.recruitment.saveJob({ title: "Short lived opening" });
    c.recruitment.removeJob(emptyJob.id);
    expect(c.recruitment.jobs().some((item) => item.id === emptyJob.id)).toBe(false);

    c.auth.logout();
    as("manager@acme.test");
    expect(c.recruitment.canManage()).toBe(false);
  });

  it("prevents self-recognition and limits praise deletion to its author or HR", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const employee = c.auth.current()!;
    expect(() => c.recognition.give({ toId: employee.id, badge: "leader", message: "Great work" })).toThrow(/cannot praise yourself/i);
    const praise = c.recognition.give({ toId: c.repos.get("users").findOne({ email: "manager@acme.test" })!.id, badge: "team_player", message: "Helpful during the release." });
    expect(c.recognition.toggleLike(praise.id).likes).toContain(employee.id);
    expect(c.recognition.toggleLike(praise.id).likes).not.toContain(employee.id);

    c.auth.logout();
    as("manager@acme.test");
    expect(() => c.recognition.remove(praise.id)).toThrow(/permission/i);
    expect(c.recognition.wall().some((p) => p.id === praise.id)).toBe(true);
  });

  it("covers onboarding tasks, role-based completion, and resignation withdrawal", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const tasks = c.lifecycle.start(employee.id, "onboarding", today());
    expect(tasks.length).toBeGreaterThan(0);
    expect(() => c.lifecycle.start(employee.id, "onboarding", today())).toThrow(/already exists/i);
    const employeeTask = tasks.find((task) => task.owner === "employee")!;
    const hrTask = c.lifecycle.addTask({ userId: employee.id, kind: "onboarding", title: "HR review step", owner: "hr" });
    expect(c.lifecycle.canToggle(employeeTask)).toBe(true);
    expect(c.lifecycle.canToggle(hrTask)).toBe(true);

    c.auth.logout();
    as("employee@acme.test");
    expect(c.lifecycle.tasks("onboarding").every((task) => task.userId === employee.id)).toBe(true);
    expect(c.lifecycle.canToggle(employeeTask)).toBe(true);
    expect(c.lifecycle.canToggle(hrTask)).toBe(false);
    expect(c.lifecycle.toggle(employeeTask.id).done).toBe(true);
    expect(() => c.lifecycle.toggle(hrTask.id)).toThrow(/belongs to hr/i);
    expect(() => c.lifecycle.start(employee.id, "onboarding", today())).toThrow(/HR admins/i);
    expect(() => c.lifecycle.addTask({ userId: employee.id, kind: "onboarding", title: "Not allowed", owner: "employee" })).toThrow(/HR admins/i);

    const resignation = c.lifecycle.resign({ lastWorkingDay: shiftDays(today(), 30), reason: "I am moving to another city." });
    expect(c.lifecycle.separations().some((item) => item.id === resignation.id)).toBe(true);
    expect(c.lifecycle.withdraw(resignation.id).status).toBe("withdrawn");
    expect(() => c.lifecycle.withdraw(resignation.id)).toThrow(/Only a pending resignation/i);

    c.auth.logout();
    as("hr@acme.test");
    c.lifecycle.removeTask(hrTask.id);
    expect(c.lifecycle.tasks("onboarding").some((task) => task.id === hrTask.id)).toBe(false);

    c.auth.logout();
    as("manager@acme.test");
    const managerTask = tasks.find((task) => task.owner === "manager")!;
    expect(c.lifecycle.canToggle(managerTask)).toBe(true);
    expect(c.lifecycle.toggle(managerTask.id).done).toBe(true);
  });
});
