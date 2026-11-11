import type { ServiceContainer } from "@/core/container";

/**
 * Single source of truth for the HTTP API, shared by the server controllers
 * and the browser client.
 *
 *   GET  /api/v1/{resource}/{query}?args=[...]     reads, no side effects
 *   POST /api/v1/{resource}/{command}  {"args":[…]} writes
 *
 * Only methods listed here are reachable over HTTP; everything else on a
 * service stays internal. `satisfies` makes TypeScript reject any name that
 * is not a real method of that service.
 */

/** Container members that are services (not infrastructure). */
export type ResourceName = Exclude<
  keyof ServiceContainer,
  // infrastructure, and services served by dedicated controllers (files, careers, cron)
  "ctx" | "bus" | "repos" | "store" | "reset" | "files" | "careers" | "dailyJobs"
>;

type MethodName<T> = { [K in keyof T]: T[K] extends (...args: never[]) => unknown ? K : never }[keyof T] & string;

export interface ResourceSpec<S> {
  readonly queries: readonly MethodName<S>[];
  readonly commands: readonly MethodName<S>[];
}

type ContractShape = { readonly [R in ResourceName]: ResourceSpec<ServiceContainer[R]> };

export const API_CONTRACT = {
  auth: {
    queries: ["current", "impersonator"],
    commands: ["login", "logout", "logoutEverywhere", "impersonate", "stopImpersonating", "changePassword", "setInitialPassword", "requestPasswordReset", "resetPassword"],
  },
  platform: {
    queries: ["plans", "plan", "companies", "company", "metrics", "overview"],
    commands: ["createPlan", "updatePlan", "setPlanModule", "archivePlan", "createCompany", "updateCompany", "setStatus", "setPlan", "setModule", "deleteCompany"],
  },
  workspace: {
    queries: ["company", "notifications"],
    commands: ["updateSettings", "markNotificationsRead"],
  },
  employees: {
    queries: ["directory", "profile", "team", "isManagerOfAnyone", "seats", "orgChart", "timeline", "probationsDue"],
    commands: ["create", "update", "resetPassword", "confirmProbation", "extendProbation", "setDelegation", "importCsv"],
  },
  organization: {
    queries: ["departments", "designations", "locations"],
    commands: ["saveDepartment", "removeDepartment", "saveDesignation", "removeDesignation", "saveLocation", "removeLocation"],
  },
  attendance: {
    queries: ["todayRecord", "month", "forDate", "regularizations", "shifts", "myShift"],
    commands: ["clockIn", "clockOut", "adminMark", "requestRegularization", "reviewRegularization", "saveShift", "removeShift", "assignShift"],
  },
  leave: {
    queries: ["types", "holidays", "countDays", "balances", "requests", "onLeave", "calendar", "compOffs"],
    commands: ["saveType", "removeType", "saveHoliday", "removeHoliday", "apply", "review", "cancel", "requestCompOff", "reviewCompOff"],
  },
  timesheets: {
    queries: ["projects", "entries"],
    commands: ["saveProject", "removeProject", "log", "removeEntry", "submit", "review"],
  },
  payroll: {
    queries: ["canManage", "runs", "run", "runPayslips", "myPayslips", "structure", "taxComparison", "declarations", "loans", "settlements", "settlementCandidates", "computeSettlement"],
    commands: ["createRun", "process", "lock", "unlock", "markPaid", "removeRun", "declare", "reviewDeclaration", "requestLoan", "reviewLoan", "draftSettlement", "approveSettlement", "markSettlementPaid"],
  },
  expenses: {
    queries: ["claims", "policy"],
    commands: ["submit", "review", "reimburse", "withdraw"],
  },
  performance: {
    queries: ["goals", "cycles", "reviews", "oneOnOnes", "myFeedbackTasks", "feedbackAbout"],
    commands: [
      "saveGoal", "setProgress", "removeGoal", "createCycle", "startCycle", "closeCycle", "publishCycle", "removeCycle", "submitSelf", "submitManager",
      "scheduleOneOnOne", "updateOneOnOne", "completeOneOnOne", "cancelOneOnOne", "requestFeedback", "giveFeedback", "declineFeedback",
    ],
  },
  recognition: {
    queries: ["wall", "leaderboard"],
    commands: ["give", "toggleLike", "remove"],
  },
  recruitment: {
    queries: ["canManage", "jobs", "candidates", "interviews"],
    commands: ["saveJob", "removeJob", "addCandidate", "updateCandidate", "moveCandidate", "hire", "scheduleInterview", "cancelInterview", "submitScorecard"],
  },
  lifecycle: {
    queries: ["tasks", "toggleableIds", "separations"],
    commands: ["start", "addTask", "toggle", "removeTask", "resign", "withdraw", "review", "complete", "submitExitInterview"],
  },
  announcements: {
    queries: ["canManage", "feed"],
    commands: ["save", "acknowledge", "remove"],
  },
  documents: {
    queries: ["documents", "templates", "previewLetter"],
    commands: ["save", "acknowledge", "sign", "remove", "saveTemplate", "removeTemplate", "generateLetter"],
  },
  helpdesk: {
    queries: ["canManage", "tickets"],
    commands: ["raise", "comment", "update"],
  },
  assets: {
    queries: ["assets"],
    commands: ["save", "assign", "returnAsset", "setStatus", "remove"],
  },
  analytics: { queries: ["report"], commands: [] },
  audit: { queries: ["entries"], commands: [] },
  reports: { queries: ["available"], commands: [] },
} as const satisfies ContractShape;

export type ApiContract = typeof API_CONTRACT;
export type ActionKind = "query" | "command";

/** Resolves whether `action` is a query or a command of `resource`, or undefined if not exposed. */
export function actionKind(resource: string, action: string): ActionKind | undefined {
  if (!Object.hasOwn(API_CONTRACT, resource)) return undefined;
  const spec: { queries: readonly string[]; commands: readonly string[] } = API_CONTRACT[resource as ResourceName];
  if (spec.queries.includes(action)) return "query";
  if (spec.commands.includes(action)) return "command";
  return undefined;
}

/** Wire format of every response body. */
export type ApiEnvelope<T> = { data: T } | { error: { code: string; message: string } };

/** What the browser needs to render the shell, returned by GET /api/v1/session. */
export interface SessionPayload {
  user?: import("@/core/domain/types").User;
  impersonator?: import("@/core/domain/types").User;
  company?: import("@/core/domain/types").Company;
  plan?: import("@/core/domain/types").Plan;
  /** Modules the company has (plan ∩ enabled ∪ add-ons). */
  modules: import("@/core/domain/types").ModuleId[];
  /** Subset of `modules` the signed-in user's role may open. */
  accessible: import("@/core/domain/types").ModuleId[];
}
