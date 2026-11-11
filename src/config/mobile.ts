import type { ModuleId } from "@/core/domain/types";

/**
 * What the phone app offers. Phones are for self-service and quick approvals
 * on the go; set-up, bulk admin and analysis stay in the web app.
 *
 * Mobile:  Home, Attendance (clock in/out, regularize, approve), Leave (apply,
 *          approve, calendar, holidays), Payslips & tax, Expenses (submit,
 *          approve), People directory, Announcements, Recognition, Documents
 *          (read, acknowledge, sign), Helpdesk (raise and follow tickets).
 * Web only: Organization set-up, Projects & Timesheets, Performance reviews,
 *          Hiring/ATS, Onboarding & Exit, Assets, Analytics, Audit log,
 *          Company settings, payroll runs and policy/template editors.
 */
export const MOBILE_MODULES: readonly ModuleId[] = [
  "dashboard",
  "attendance",
  "leave",
  "payroll",
  "expenses",
  "employees",
  "announcements",
  "recognition",
  "documents",
  "helpdesk",
];

const MOBILE_SET = new Set<ModuleId>(MOBILE_MODULES);

export const isMobileModule = (id: ModuleId) => MOBILE_SET.has(id);

/** Workspace routes outside the module catalog that are web-only. */
export const DESKTOP_ONLY_PATHS = ["/app/settings"];

/** Bottom tab bar per role (first four the user can open are shown; the rest live under "More"). */
export const MOBILE_TAB_PRIORITY: Record<string, ModuleId[]> = {
  hr_admin: ["dashboard", "leave", "attendance", "employees", "announcements"],
  manager: ["dashboard", "leave", "attendance", "employees", "expenses"],
  finance: ["dashboard", "expenses", "payroll", "leave", "attendance"],
  recruiter: ["dashboard", "attendance", "leave", "employees", "announcements"],
  employee: ["dashboard", "attendance", "leave", "payroll", "expenses"],
};

/** Page tabs that are set-up or bulk work and are hidden on phones. */
const DESKTOP_ONLY_TABS: Partial<Record<ModuleId, readonly string[]>> = {
  attendance: ["shifts"],
  leave: ["policies"],
  payroll: ["runs", "settlements"],
  documents: ["templates"],
};

/** Drops a page's web-only tabs when rendering on a phone. */
export function forDevice<T extends { id: string }>(module: ModuleId, tabs: T[], mobile: boolean): T[] {
  const hidden = DESKTOP_ONLY_TABS[module];
  if (!mobile || !hidden) return tabs;
  return tabs.filter((t) => !hidden.includes(t.id));
}
