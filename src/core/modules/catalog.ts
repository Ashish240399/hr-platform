import type { Company, CompanyTemplateId, ModuleId, Plan, Role } from "../domain/types";

export type ModuleCategory = "core" | "time" | "money" | "talent" | "workplace" | "insights";

export interface ModuleDefinition {
  id: ModuleId;
  name: string;
  tagline: string;
  category: ModuleCategory;
  /** Tenant roles that may open the module. The platform owner can open everything. */
  roles: Role[];
  core?: boolean;
  requires?: ModuleId[];
  features: string[];
}

const ALL: Role[] = ["hr_admin", "manager", "finance", "recruiter", "employee"];

export const CATEGORY_LABELS: Record<ModuleCategory, string> = {
  core: "Core HR",
  time: "Time & Attendance",
  money: "Payroll & Expenses",
  talent: "Talent",
  workplace: "Workplace",
  insights: "Insights",
};

export const MODULES: ModuleDefinition[] = [
  {
    id: "dashboard",
    name: "Home",
    tagline: "Role-aware home with quick actions",
    category: "core",
    roles: ALL,
    core: true,
    features: ["Clock in/out", "Pending approvals", "Birthdays & anniversaries", "Who is on leave"],
  },
  {
    id: "employees",
    name: "Employees",
    tagline: "Employee directory and profiles",
    category: "core",
    roles: ALL,
    core: true,
    features: ["Directory", "Employee profiles", "Reporting lines", "Invite with temporary password"],
  },
  {
    id: "organization",
    name: "Organization",
    tagline: "Departments, designations, locations, org chart",
    category: "core",
    roles: ALL,
    core: true,
    features: ["Departments", "Designations", "Locations", "Org chart"],
  },
  {
    id: "attendance",
    name: "Attendance",
    tagline: "Web clock-in, regularization and team attendance",
    category: "time",
    roles: ALL,
    features: ["Clock in/out", "Late & half-day rules", "Regularization requests", "Team register"],
  },
  {
    id: "leave",
    name: "Leave",
    tagline: "Leave types, balances, approvals and holidays",
    category: "time",
    roles: ALL,
    features: ["Leave policies", "Balances", "Manager approvals", "Holiday calendar"],
  },
  {
    id: "timesheets",
    name: "Projects & Timesheets",
    tagline: "Projects, time logging and approvals",
    category: "time",
    roles: ALL,
    features: ["Projects & members", "Daily time logs", "Submit & approve", "Billable hours"],
  },
  {
    id: "payroll",
    name: "Payroll",
    tagline: "Salary structures, payroll runs and payslips",
    category: "money",
    roles: ["hr_admin", "finance", "manager", "recruiter", "employee"],
    requires: ["attendance", "leave"],
    features: ["CTC breakdown", "Loss-of-pay from leave", "PF / PT / TDS deductions", "Lock & publish payslips"],
  },
  {
    id: "expenses",
    name: "Expenses",
    tagline: "Expense claims and reimbursements",
    category: "money",
    roles: ALL,
    features: ["Claims", "Manager approval", "Finance reimbursement", "Category spend"],
  },
  {
    id: "performance",
    name: "Performance",
    tagline: "Goals, review cycles and ratings",
    category: "talent",
    roles: ALL,
    features: ["Goals / OKRs", "Self & manager review", "Publish and lock ratings", "Team progress"],
  },
  {
    id: "recognition",
    name: "Recognition",
    tagline: "Praise wall with badges",
    category: "talent",
    roles: ALL,
    features: ["Peer praise", "Badges", "Likes", "Leaderboard"],
  },
  {
    id: "recruitment",
    name: "Hiring",
    tagline: "Job openings and candidate pipeline",
    category: "talent",
    roles: ["hr_admin", "recruiter", "manager"],
    features: ["Job openings", "Candidate pipeline", "Ratings & notes", "Convert hire to employee"],
  },
  {
    id: "onboarding",
    name: "Onboarding & Exit",
    tagline: "Joining checklists, resignations and offboarding",
    category: "talent",
    roles: ALL,
    features: ["Onboarding checklist", "Resignation workflow", "Exit checklist", "Asset recovery reminder"],
  },
  {
    id: "announcements",
    name: "Announcements",
    tagline: "Company news with acknowledgements",
    category: "workplace",
    roles: ALL,
    features: ["Company or department audience", "Pinning", "Acknowledgements"],
  },
  {
    id: "documents",
    name: "Documents",
    tagline: "Policies, handbooks and employee letters",
    category: "workplace",
    roles: ALL,
    features: ["Company policies", "Employee letters", "Read acknowledgements"],
  },
  {
    id: "helpdesk",
    name: "Helpdesk",
    tagline: "Employee tickets for HR, IT and payroll",
    category: "workplace",
    roles: ALL,
    features: ["Raise tickets", "Assign & resolve", "Comment threads", "Priority"],
  },
  {
    id: "assets",
    name: "Assets",
    tagline: "Track laptops and equipment issued to employees",
    category: "workplace",
    roles: ALL,
    features: ["Inventory", "Assign & return", "Repair status", "My assets"],
  },
  {
    id: "analytics",
    name: "HR Analytics",
    tagline: "Headcount, attrition, leave, payroll cost",
    category: "insights",
    roles: ["hr_admin", "finance"],
    features: ["Headcount by department", "Attendance trend", "Payroll cost", "Hiring funnel"],
  },
  {
    id: "audit",
    name: "Audit Log",
    tagline: "Who changed what, and when",
    category: "insights",
    roles: ["hr_admin"],
    features: ["Sensitive change log", "Approval history", "Payroll lock trail"],
  },
];

const BY_ID = new Map(MODULES.map((m) => [m.id, m]));
export const CORE_MODULES: ModuleId[] = MODULES.filter((m) => m.core).map((m) => m.id);
export const ALL_MODULE_IDS: ModuleId[] = MODULES.map((m) => m.id);

/** Plans the platform ships with. The platform owner can edit them afterwards. */
export const DEFAULT_PLANS: Omit<Plan, "createdAt" | "updatedAt">[] = [
  {
    id: "starter",
    name: "Starter",
    description: "Core HR, attendance and leave for small teams.",
    pricePerEmployee: 79,
    seatLimit: 50,
    sortOrder: 1,
    modules: [...CORE_MODULES, "attendance", "leave", "announcements", "documents"],
  },
  {
    id: "growth",
    name: "Growth",
    description: "Adds payroll, expenses, performance and workplace tools.",
    pricePerEmployee: 199,
    seatLimit: 500,
    sortOrder: 2,
    highlighted: true,
    modules: [
      ...CORE_MODULES,
      "attendance",
      "leave",
      "announcements",
      "documents",
      "payroll",
      "expenses",
      "helpdesk",
      "onboarding",
      "performance",
      "recognition",
      "assets",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    description: "Everything, including hiring, timesheets, analytics and audit.",
    pricePerEmployee: 349,
    seatLimit: 10000,
    sortOrder: 3,
    modules: [...ALL_MODULE_IDS],
  },
];

export interface CompanyTemplate {
  id: CompanyTemplateId;
  name: string;
  description: string;
  recommendedPlan: string;
  modules: ModuleId[];
}

export const COMPANY_TEMPLATES: CompanyTemplate[] = [
  {
    id: "startup",
    name: "Startup",
    description: "Up to ~50 people. Directory, attendance, leave and announcements.",
    recommendedPlan: "starter",
    modules: ["attendance", "leave", "announcements", "documents"],
  },
  {
    id: "services",
    name: "IT / Services",
    description: "Payroll, expenses, performance, projects and timesheets.",
    recommendedPlan: "enterprise",
    modules: [
      "attendance", "leave", "announcements", "documents", "payroll", "expenses", "helpdesk",
      "onboarding", "performance", "recognition", "assets", "recruitment", "timesheets", "analytics",
    ],
  },
  {
    id: "manufacturing",
    name: "Manufacturing / Retail",
    description: "Attendance-heavy teams with payroll and assets.",
    recommendedPlan: "growth",
    modules: ["attendance", "leave", "announcements", "documents", "payroll", "expenses", "helpdesk", "assets", "onboarding"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    description: "Every module, including analytics and audit log.",
    recommendedPlan: "enterprise",
    modules: ALL_MODULE_IDS.filter((m) => !CORE_MODULES.includes(m)),
  },
  {
    id: "custom",
    name: "Custom",
    description: "Start with core HR and pick modules yourself.",
    recommendedPlan: "starter",
    modules: [],
  },
];

const uniq = <T,>(xs: T[]) => [...new Set(xs)];

/** Pure packaging rules. Framework-free so the server can reuse them. */
export const ModuleCatalog = {
  all: () => MODULES,
  get(id: ModuleId): ModuleDefinition {
    const m = BY_ID.get(id);
    if (!m) throw new Error(`Unknown module ${id}`);
    return m;
  },
  exists: (id: string): id is ModuleId => BY_ID.has(id as ModuleId),

  /** Adds core modules and transitive requirements; keeps catalog order. */
  resolve(ids: ModuleId[]): ModuleId[] {
    const set = new Set<ModuleId>([...CORE_MODULES, ...ids]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const id of [...set]) {
        for (const req of BY_ID.get(id)?.requires ?? []) {
          if (!set.has(req)) {
            set.add(req);
            grew = true;
          }
        }
      }
    }
    return ALL_MODULE_IDS.filter((id) => set.has(id));
  },

  /** Modules that (transitively) require `id`. */
  dependents(id: ModuleId): ModuleId[] {
    const out = new Set<ModuleId>();
    const walk = (target: ModuleId) => {
      for (const m of MODULES) {
        if (m.requires?.includes(target) && !out.has(m.id)) {
          out.add(m.id);
          walk(m.id);
        }
      }
    };
    walk(id);
    return [...out];
  },

  /** Enabling pulls in requirements; disabling cascades to dependents. Core can't be disabled. */
  toggle(current: ModuleId[], id: ModuleId, on: boolean): ModuleId[] {
    if (on) return ModuleCatalog.resolve([...current, id]);
    if (BY_ID.get(id)?.core) return ModuleCatalog.resolve(current);
    const drop = new Set<ModuleId>([id, ...ModuleCatalog.dependents(id)]);
    return ModuleCatalog.resolve(current.filter((m) => !drop.has(m)));
  },

  planIncludes: (plan: Pick<Plan, "modules"> | undefined, id: ModuleId) =>
    !!BY_ID.get(id)?.core || !!plan?.modules.includes(id),

  /**
   * What a tenant actually gets: (enabled ∩ plan) ∪ add-ons ∪ core.
   * A module whose requirement is unavailable is dropped.
   */
  effective(company: Pick<Company, "enabledModules" | "addOnModules">, plan: Pick<Plan, "modules"> | undefined): ModuleId[] {
    const allowed = new Set<ModuleId>([
      ...CORE_MODULES,
      ...company.enabledModules.filter((m) => plan?.modules.includes(m)),
      ...(company.addOnModules ?? []),
    ]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const id of [...allowed]) {
        if ((BY_ID.get(id)?.requires ?? []).some((r) => !allowed.has(r))) {
          allowed.delete(id);
          changed = true;
        }
      }
    }
    return ALL_MODULE_IDS.filter((id) => allowed.has(id));
  },

  roleCanUse: (id: ModuleId, role: Role) => role === "super_admin" || !!BY_ID.get(id)?.roles.includes(role),

  /** Cheapest plan (by sort order) that includes the module. */
  minimumPlanFor(id: ModuleId, plans: Plan[]): Plan | undefined {
    return [...plans].sort((a, b) => a.sortOrder - b.sortOrder).find((p) => ModuleCatalog.planIncludes(p, id));
  },

  /** Keeps a plan's module list valid: core always in, requirements pulled in. */
  normalizePlanModules: (ids: ModuleId[]) => ModuleCatalog.resolve(uniq(ids)),
};
