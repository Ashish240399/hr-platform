import { describe, expect, it } from "vitest";
import { CORE_MODULES, DEFAULT_PLANS, ModuleCatalog } from "@/core/modules/catalog";

describe("ModuleCatalog", () => {
  it("always includes core modules and pulls in requirements", () => {
    const r = ModuleCatalog.resolve(["payroll"]);
    for (const c of CORE_MODULES) expect(r).toContain(c);
    expect(r).toContain("attendance");
    expect(r).toContain("leave");
  });

  it("disabling a requirement cascades to dependents", () => {
    const on = ModuleCatalog.resolve(["payroll"]);
    const off = ModuleCatalog.toggle(on, "leave", false);
    expect(off).not.toContain("leave");
    expect(off).not.toContain("payroll");
    expect(off).toContain("attendance");
  });

  it("core modules cannot be disabled", () => {
    expect(ModuleCatalog.toggle(CORE_MODULES, "employees", false)).toContain("employees");
  });

  it("effective modules = (enabled ∩ plan) ∪ add-ons", () => {
    const starter = DEFAULT_PLANS.find((p) => p.id === "starter")!;
    const eff = ModuleCatalog.effective({ enabledModules: ["leave", "payroll"], addOnModules: ["helpdesk"] }, starter);
    expect(eff).toContain("leave");
    expect(eff).not.toContain("payroll"); // not in plan
    expect(eff).toContain("helpdesk"); // add-on
  });

  it("drops a module whose requirement is unavailable", () => {
    const eff = ModuleCatalog.effective({ enabledModules: [], addOnModules: ["payroll"] }, { modules: [] });
    expect(eff).not.toContain("payroll");
  });

  it("finds the cheapest plan for a module", () => {
    const plans = DEFAULT_PLANS.map((p) => ({ ...p, createdAt: "", updatedAt: "" }));
    expect(ModuleCatalog.minimumPlanFor("leave", plans)?.id).toBe("starter");
    expect(ModuleCatalog.minimumPlanFor("payroll", plans)?.id).toBe("growth");
    expect(ModuleCatalog.minimumPlanFor("recruitment", plans)?.id).toBe("enterprise");
  });
});
