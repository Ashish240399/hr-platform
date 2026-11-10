import { describe, expect, it } from "vitest";
import { setup } from "./helpers";

describe("Tenant isolation and plan gating", () => {
  it("never returns another tenant's records", () => {
    const { c, as } = setup();
    as("hr@brightside.test");
    const ids = new Set(c.employees.directory().map((u) => u.companyId));
    expect(ids.size).toBe(1);
    const acmeLeave = c.repos.get("leaveRequests").findAll().find((l) => l.companyId !== c.ctx.companyId())!;
    expect(() => c.leave.review(acmeLeave.id, true)).toThrow(/not found/);
  });

  it("blocks modules outside the plan at the service layer", () => {
    const { c, as } = setup();
    as("hr@nimbus.test");
    expect(() => c.payroll.runs()).toThrow(/not included in your plan/);
    expect(() => c.recruitment.jobs()).toThrow(/not included/);
    expect(c.leave.types().length).toBeGreaterThan(0);
  });

  it("blocks roles that may not use a module", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    expect(() => c.analytics.report()).toThrow();
    expect(() => c.audit.entries()).toThrow();
  });

  it("hides sensitive fields from colleagues", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const hr = c.employees.directory().find((u) => u.role === "hr_admin")!;
    expect(hr.annualCtc).toBeUndefined();
    expect((hr as Record<string, unknown>).password).toBeUndefined();
    const me = c.employees.profile(c.auth.current()!.id);
    expect(me.annualCtc).toBeGreaterThan(0);
  });

  it("managers see their reporting tree only", () => {
    const { c, as } = setup();
    as("manager@acme.test");
    const team = c.employees.team();
    expect(team.length).toBeGreaterThan(0);
    expect(team.every((u) => u.role !== "hr_admin")).toBe(true);
  });

  it("enforces the seat limit when adding employees", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    c.platform.updatePlan("starter", { seatLimit: 6 });
    c.auth.logout();
    as("hr@nimbus.test");
    expect(() => c.employees.create({ name: "New Person", email: "new@nimbus.test", role: "employee" })).toThrow(/Seat limit/);
  });
});
