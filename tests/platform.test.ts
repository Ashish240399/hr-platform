import { describe, expect, it } from "vitest";
import { setup } from "./helpers";

describe("Platform owner", () => {
  it("creates a company with a plan and a temporary-password admin", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    const { company, admin, temporaryPassword } = c.platform.createCompany({
      name: "Globex", contactEmail: "it@globex.test", template: "startup", planId: "starter",
      adminName: "Gina Admin", adminEmail: "gina@globex.test",
    });
    expect(company.planId).toBe("starter");
    expect(admin.mustChangePassword).toBe(true);
    c.auth.logout();
    c.auth.login("gina@globex.test", temporaryPassword);
    expect(c.ctx.canAccess("leave")).toBe(true);
    expect(c.ctx.canAccess("payroll")).toBe(false);
  });

  it("only the platform owner can manage plans and companies", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    expect(() => c.platform.companies()).toThrow(/Platform owner/);
    expect(() => c.platform.setPlanModule("starter", "payroll", true)).toThrow();
  });

  it("downgrading a plan removes modules; add-ons survive", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    const bright = c.platform.companies().find((x) => x.slug === "brightside")!;
    c.platform.setModule(bright.id, "recruitment", true); // outside Growth → add-on
    expect(c.platform.company(bright.id).addOnModules).toContain("recruitment");
    c.platform.setPlan(bright.id, "starter");
    const m = c.platform.metrics(c.platform.company(bright.id)).modules;
    expect(m).not.toContain("payroll");
    expect(m).toContain("recruitment");
  });

  it("editing a plan changes every tenant on it", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    c.platform.setPlanModule("starter", "helpdesk", true);
    const nimbus = c.platform.companies().find((x) => x.slug === "nimbus")!;
    // enabled list does not have helpdesk yet; plan offers it, admin toggles it on
    c.platform.setModule(nimbus.id, "helpdesk", true);
    expect(c.platform.metrics(c.platform.company(nimbus.id)).modules).toContain("helpdesk");
    expect(c.platform.company(nimbus.id).addOnModules).not.toContain("helpdesk");
  });

  it("enforces the seat limit when downgrading", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    c.platform.updatePlan("starter", { seatLimit: 5 });
    const acme = c.platform.companies().find((x) => x.slug === "acme")!;
    expect(() => c.platform.setPlan(acme.id, "starter")).toThrow(/allows 5/);
  });

  it("impersonates an HR admin and returns", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    const acme = c.platform.companies().find((x) => x.slug === "acme")!;
    c.auth.impersonate(acme.id);
    expect(c.auth.current()?.role).toBe("hr_admin");
    expect(c.auth.impersonator()?.role).toBe("super_admin");
    c.auth.stopImpersonating();
    expect(c.auth.current()?.role).toBe("super_admin");
  });

  it("suspended tenants cannot sign in", () => {
    const { c, as } = setup();
    as("owner@peoplix.app");
    const nimbus = c.platform.companies().find((x) => x.slug === "nimbus")!;
    c.platform.setStatus(nimbus.id, "suspended");
    c.auth.logout();
    expect(() => as("hr@nimbus.test")).toThrow(/suspended/);
  });
});
