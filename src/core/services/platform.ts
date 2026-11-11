import { z } from "zod";
import { conflict, forbidden, notFound, validation } from "../domain/errors";
import {
  GLOBAL_COLLECTIONS,
  type CollectionName,
  type Company,
  type CompanySettings,
  type ModuleId,
  type Plan,
  type TenantEntity,
  type User,
} from "../domain/types";
import { shiftDays, today } from "../infrastructure/dates";
import { slugify } from "../infrastructure/ids";
import { ALL_MODULE_IDS, COMPANY_TEMPLATES, ModuleCatalog } from "../modules/catalog";
import type { IRepository } from "../repositories/repository";
import { generateTempPassword } from "./auth";
import { parse } from "./base";
import type { ServiceContext } from "./context";

export const TENANT_COLLECTIONS: CollectionName[] = [
  "departments", "designations", "locations", "attendance", "regularizations", "leaveTypes",
  "leaveRequests", "holidays", "projects", "timesheets", "payrollRuns", "payslips", "expenses",
  "goals", "reviewCycles", "reviews", "praise", "jobs", "candidates", "checklists", "separations",
  "assets", "announcements", "documents", "tickets", "notifications", "audit",
  "employmentEvents", "shifts", "compOffs", "taxDeclarations", "loans", "settlements", "oneOnOnes",
  "feedback", "interviews", "letterTemplates", "files",
];

export const DEFAULT_SETTINGS: CompanySettings = {
  workWeek: [1, 2, 3, 4, 5],
  shiftStart: "09:30",
  shiftEnd: "18:30",
  graceMinutes: 15,
  currency: "INR",
  timezone: "Asia/Kolkata",
  payrollDay: 1,
};

const moduleId = z.string().refine(ModuleCatalog.exists, "Unknown module") as unknown as z.ZodType<ModuleId>;

const planSchema = z.object({
  name: z.string().trim().min(2).max(40),
  description: z.string().trim().max(200).default(""),
  pricePerEmployee: z.number().min(0).max(100000),
  seatLimit: z.number().int().min(1).max(1000000),
  modules: z.array(moduleId),
  highlighted: z.boolean().optional(),
});
export type PlanInput = z.input<typeof planSchema>;

const companySchema = z.object({
  name: z.string().trim().min(2).max(80),
  industry: z.string().trim().max(60).default("Technology"),
  country: z.string().trim().max(60).default("India"),
  contactEmail: z.email(),
  template: z.enum(["startup", "services", "manufacturing", "enterprise", "custom"]),
  planId: z.string().min(1),
  status: z.enum(["active", "trial"]).default("trial"),
  modules: z.array(moduleId).optional(),
  adminName: z.string().trim().min(2).max(80),
  adminEmail: z.email(),
});
export type CompanyInput = z.input<typeof companySchema>;

export interface CompanyMetrics {
  company: Company;
  plan?: Plan;
  employees: number;
  seatLimit: number;
  mrr: number;
  modules: ModuleId[];
}

/** Platform-owner operations: plans, tenants, packaging. */
export class PlatformService {
  constructor(private readonly ctx: ServiceContext) {}

  private owner(): User {
    const actor = this.ctx.requireActor();
    if (actor.role !== "super_admin") throw forbidden("Platform owner only");
    return actor;
  }

  /* ---------------------------- plans ---------------------------- */

  plans(includeArchived = false): Plan[] {
    this.owner();
    return this.ctx
      .repo("plans")
      .findAll({ orderBy: { field: "sortOrder" } })
      .filter((p) => includeArchived || !p.archived);
  }

  plan(id: string): Plan {
    this.owner();
    const p = this.ctx.repo("plans").findById(id);
    if (!p) throw notFound("Plan");
    return p;
  }

  createPlan(input: PlanInput): Plan {
    this.owner();
    const data = parse(planSchema, input);
    const id = slugify(data.name);
    if (this.ctx.repo("plans").findById(id)) throw conflict("A plan with this name already exists");
    const plan = this.ctx.repo("plans").create({
      ...data,
      id,
      modules: ModuleCatalog.normalizePlanModules(data.modules),
      sortOrder: this.plans(true).length + 1,
    });
    this.ctx.emit("plans", "create", plan.id);
    return plan;
  }

  updatePlan(id: string, input: Partial<PlanInput>): Plan {
    this.owner();
    const current = this.plan(id);
    const data = parse(planSchema.partial(), input);
    const next = this.ctx.repo("plans").update(id, {
      ...data,
      modules: data.modules ? ModuleCatalog.normalizePlanModules(data.modules) : current.modules,
    });
    this.ctx.emit("plans", "update", id);
    this.ctx.emit("companies", "update");
    return next;
  }

  /** Switch one module on or off for a plan. Every tenant on the plan follows immediately. */
  setPlanModule(planId: string, module: ModuleId, on: boolean): Plan {
    const plan = this.plan(planId);
    return this.updatePlan(planId, { modules: ModuleCatalog.toggle(plan.modules, module, on) });
  }

  archivePlan(id: string) {
    this.owner();
    if (this.ctx.repo("companies").count({ planId: id }) > 0)
      throw conflict("Move companies off this plan before archiving it");
    this.ctx.repo("plans").update(id, { archived: true });
    this.ctx.emit("plans", "update", id);
  }

  /* -------------------------- companies -------------------------- */

  companies(): Company[] {
    this.owner();
    return this.ctx.repo("companies").findAll({ orderBy: { field: "name" } });
  }

  company(id: string): Company {
    this.owner();
    const c = this.ctx.repo("companies").findById(id);
    if (!c) throw notFound("Company");
    return c;
  }

  metrics(company: Company): CompanyMetrics {
    this.owner();
    const plan = this.ctx.repo("plans").findById(company.planId);
    const employees = this.ctx
      .repo("users")
      .findAll({ where: { companyId: company.id } })
      .filter((u) => u.status !== "exited" && u.status !== "disabled").length;
    return {
      company,
      plan,
      employees,
      seatLimit: plan?.seatLimit ?? 0,
      mrr: company.status === "active" ? employees * (plan?.pricePerEmployee ?? 0) : 0,
      modules: ModuleCatalog.effective(company, plan),
    };
  }

  overview() {
    const all = this.companies().map((c) => this.metrics(c));
    const usage = ALL_MODULE_IDS.map((id) => ({
      id,
      companies: all.filter((m) => m.modules.includes(id)).length,
    }));
    return {
      companies: all,
      total: all.length,
      active: all.filter((m) => m.company.status === "active").length,
      trial: all.filter((m) => m.company.status === "trial").length,
      suspended: all.filter((m) => m.company.status === "suspended").length,
      employees: all.reduce((s, m) => s + m.employees, 0),
      mrr: all.reduce((s, m) => s + m.mrr, 0),
      usage,
    };
  }

  /** Creates a tenant and its first HR admin. Returns the one-time temporary password. */
  createCompany(input: CompanyInput): { company: Company; admin: User; temporaryPassword: string } {
    this.owner();
    const data = parse(companySchema, input);
    const plan = this.plan(data.planId);
    const adminEmail = data.adminEmail.toLowerCase();
    if (this.ctx.repo("users").findOne({ email: adminEmail })) throw conflict("That admin email is already in use");

    let slug = slugify(data.name) || "company";
    let n = 1;
    while (this.ctx.repo("companies").findOne({ slug })) slug = `${slugify(data.name)}-${++n}`;

    const template = COMPANY_TEMPLATES.find((t) => t.id === data.template)!;
    const wanted = ModuleCatalog.resolve(data.modules ?? template.modules);
    const company = this.ctx.repo("companies").create({
      name: data.name,
      slug,
      industry: data.industry,
      country: data.country,
      contactEmail: data.contactEmail.toLowerCase(),
      template: data.template,
      planId: plan.id,
      status: data.status,
      enabledModules: wanted.filter((m) => ModuleCatalog.planIncludes(plan, m)),
      addOnModules: [],
      trialEndsAt: data.status === "trial" ? shiftDays(today(), 14) : undefined,
      settings: { ...DEFAULT_SETTINGS },
    });

    const temporaryPassword = generateTempPassword();
    const admin = this.ctx.repo("users").create({
      companyId: company.id,
      name: data.adminName,
      email: adminEmail,
      password: this.ctx.passwords.hash(temporaryPassword),
      role: "hr_admin",
      status: "invited",
      mustChangePassword: true,
      employeeCode: "EMP001",
      joiningDate: today(),
      employmentType: "full_time",
    });

    // Sensible defaults so the workspace is usable on day one.
    const cid = company.id;
    this.ctx.repo("leaveTypes").createMany([
      { companyId: cid, name: "Casual Leave", code: "CL", annualQuota: 12, paid: true, carryForward: false, color: "#6366f1" },
      { companyId: cid, name: "Sick Leave", code: "SL", annualQuota: 8, paid: true, carryForward: false, color: "#ef4444" },
      { companyId: cid, name: "Earned Leave", code: "EL", annualQuota: 15, paid: true, carryForward: true, color: "#10b981", carryForwardLimit: 30, encashable: true },
      { companyId: cid, name: "Unpaid Leave", code: "LOP", annualQuota: 365, paid: false, carryForward: false, color: "#64748b" },
      { companyId: cid, name: "Comp Off", code: "CO", annualQuota: 0, paid: true, carryForward: false, color: "#f59e0b", isCompOff: true },
    ]);
    this.ctx.repo("departments").createMany([
      { companyId: cid, name: "Human Resources", code: "HR", headId: admin.id },
    ]);

    this.ctx.emit("companies", "create", company.id);
    this.ctx.emit("users", "create", admin.id);
    return { company, admin, temporaryPassword };
  }

  updateCompany(id: string, patch: Partial<Pick<Company, "name" | "industry" | "country" | "contactEmail">>): Company {
    this.company(id);
    if (patch.name !== undefined && patch.name.trim().length < 2) throw validation("Name is too short");
    const c = this.ctx.repo("companies").update(id, patch);
    this.ctx.emit("companies", "update", id);
    return c;
  }

  setStatus(id: string, status: Company["status"]): Company {
    this.company(id);
    const c = this.ctx.repo("companies").update(id, {
      status,
      trialEndsAt: status === "trial" ? shiftDays(today(), 14) : undefined,
    });
    this.ctx.emit("companies", "update", id);
    return c;
  }

  /**
   * Moves a tenant to another plan. Modules the new plan does not include stop
   * being available at once (they stay remembered, so an upgrade restores them).
   */
  setPlan(id: string, planId: string): Company {
    const company = this.company(id);
    const plan = this.plan(planId);
    const employees = this.metrics(company).employees;
    if (employees > plan.seatLimit)
      throw conflict(`${company.name} has ${employees} employees; ${plan.name} allows ${plan.seatLimit}`);
    const previous = this.ctx.repo("plans").findById(company.planId);
    // Modules newly unlocked by an upgrade are switched on by default.
    const unlocked = plan.modules.filter((m) => !previous?.modules.includes(m));
    const c = this.ctx.repo("companies").update(id, {
      planId,
      enabledModules: ModuleCatalog.resolve([...company.enabledModules, ...unlocked]),
      addOnModules: company.addOnModules.filter((m) => !plan.modules.includes(m)),
    });
    this.ctx.emit("companies", "update", id);
    return c;
  }

  /**
   * Switches a module for one tenant. Inside the plan it is a normal toggle;
   * outside the plan it is recorded as an add-on granted by the platform owner.
   */
  setModule(id: string, module: ModuleId, on: boolean): Company {
    const company = this.company(id);
    const plan = this.plan(company.planId);
    if (ModuleCatalog.get(module).core) throw validation("Core modules are always on");
    const inPlan = (m: ModuleId) => ModuleCatalog.planIncludes(plan, m);
    let enabled = company.enabledModules;
    let addOns = company.addOnModules;

    if (on) {
      const needed = ModuleCatalog.resolve([module]).filter((m) => !ModuleCatalog.get(m).core);
      for (const m of needed) {
        if (inPlan(m)) enabled = ModuleCatalog.resolve([...enabled, m]);
        else if (!addOns.includes(m)) addOns = [...addOns, m];
      }
    } else {
      const drop = new Set<ModuleId>([module, ...ModuleCatalog.dependents(module)]);
      enabled = ModuleCatalog.resolve(enabled.filter((m) => !drop.has(m)));
      addOns = addOns.filter((m) => !drop.has(m));
    }
    const c = this.ctx.repo("companies").update(id, { enabledModules: enabled, addOnModules: addOns });
    this.ctx.emit("companies", "update", id);
    return c;
  }

  /** Deletes a tenant and every record it owns. */
  deleteCompany(id: string) {
    this.company(id);
    for (const name of TENANT_COLLECTIONS) {
      if (GLOBAL_COLLECTIONS.includes(name)) continue;
      (this.ctx.repo(name) as unknown as IRepository<TenantEntity>).deleteWhere({ companyId: id });
    }
    this.ctx.repo("users").deleteWhere({ companyId: id });
    this.ctx.repo("companies").delete(id);
    this.ctx.emit("companies", "delete", id);
  }
}
