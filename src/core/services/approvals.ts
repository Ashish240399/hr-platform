import { conflict, forbidden } from "../domain/errors";
import type { ApprovalKind, ApprovalState, ApproverRole, User } from "../domain/types";
import { today } from "../infrastructure/dates";
import { nowIso } from "../infrastructure/ids";
import type { AccessPolicy } from "./access";
import type { ServiceContext } from "./context";

export const DEFAULT_FLOWS: Record<ApprovalKind, ApproverRole[]> = {
  leave: ["manager"],
  expense: ["manager"],
  regularization: ["manager"],
};

export const APPROVER_LABELS: Record<ApproverRole, string> = {
  manager: "Reporting manager",
  hr_admin: "HR",
  finance: "Finance",
};

/** Requests with an `approval` state; old records without one are a single manager step. */
interface Approvable {
  userId: string;
  status: string;
  approval?: ApprovalState;
}

/**
 * Multi-level approval engine shared by leave, expenses, regularization and
 * comp-off. A company configures an ordered chain per request type (e.g.
 * manager → HR). Each step is acted on by:
 *   manager  – anyone above the requester in the reporting line
 *   hr_admin – any HR admin
 *   finance  – any finance user
 * HR admins can act on any step (override). Anyone who delegated their
 * approvals to the caller for today is treated as the caller.
 */
export class ApprovalWorkflow {
  constructor(private readonly ctx: ServiceContext, private readonly access: AccessPolicy) {}

  flow(kind: ApprovalKind): ApproverRole[] {
    const configured = this.ctx.company()?.settings.approvalFlows?.[kind];
    return configured?.length ? configured : DEFAULT_FLOWS[kind];
  }

  start(kind: ApprovalKind): ApprovalState {
    return { steps: [...this.flow(kind)], current: 0, log: [] };
  }

  state(item: Approvable): ApprovalState {
    return item.approval ?? { steps: ["manager"], current: 0, log: [] };
  }

  currentRole(item: Approvable): ApproverRole {
    const s = this.state(item);
    return s.steps[Math.min(s.current, s.steps.length - 1)];
  }

  /** Can `who` act on `role` for `requesterId` by themselves (no delegation)? */
  private directlyCan(who: User, role: ApproverRole, requesterId: string): boolean {
    if (who.role === "hr_admin") return true;
    if (requesterId === who.id) return false;
    if (role === "manager") return this.access.reportIds(who.id).includes(requesterId);
    if (role === "finance") return who.role === "finance";
    return false;
  }

  /** People who delegated their approvals to `actor` today. */
  private delegators(actor: User): User[] {
    const d = today();
    return this.access
      .companyUsers()
      .filter((u) => u.delegation?.toUserId === actor.id && u.delegation.from <= d && u.delegation.to >= d);
  }

  canAct(actor: User, item: Approvable): boolean {
    if (item.status !== "pending" && item.status !== "submitted") return false;
    if (item.userId === actor.id) return actor.role === "hr_admin";
    const role = this.currentRole(item);
    if (this.directlyCan(actor, role, item.userId)) return true;
    return this.delegators(actor).some((d) => d.id !== item.userId && this.directlyCan(d, role, item.userId));
  }

  /** Who should be told that a step is waiting. */
  approversFor(item: Approvable): string[] {
    const role = this.currentRole(item);
    const users = this.access.companyUsers().filter((u) => u.status !== "exited" && u.status !== "disabled");
    let ids: string[];
    if (role === "manager") {
      const requester = users.find((u) => u.id === item.userId);
      ids = requester?.managerId ? [requester.managerId] : users.filter((u) => u.role === "hr_admin").map((u) => u.id);
    } else {
      ids = users.filter((u) => u.role === role).map((u) => u.id);
    }
    // Route to delegates of anyone away today.
    const d = today();
    return [
      ...new Set(
        ids.map((id) => {
          const u = users.find((x) => x.id === id);
          return u?.delegation && u.delegation.from <= d && u.delegation.to >= d ? u.delegation.toUserId : id;
        }),
      ),
    ].filter((id) => id !== item.userId);
  }

  /**
   * Records a decision. Returns the new state and the final outcome:
   * "approved" after the last step, "rejected" at any step, or undefined
   * while further steps remain.
   */
  decide(actor: User, item: Approvable, approve: boolean, note?: string): { approval: ApprovalState; outcome?: "approved" | "rejected" } {
    if (item.status !== "pending" && item.status !== "submitted") throw conflict("This request was already reviewed");
    if (!this.canAct(actor, item)) throw forbidden();
    const s = this.state(item);
    const step = this.currentRole(item);
    const log = [...s.log, { step, by: actor.id, decision: approve ? ("approved" as const) : ("rejected" as const), at: nowIso(), note }];
    if (!approve) return { approval: { ...s, log }, outcome: "rejected" };
    const next = s.current + 1;
    if (next >= s.steps.length) return { approval: { ...s, current: s.steps.length - 1, log }, outcome: "approved" };
    return { approval: { ...s, current: next, log } };
  }

  /** Adds `awaitingMe` for the caller. */
  annotate<T extends Approvable>(items: T[], actor: User): (T & { awaitingMe: boolean })[] {
    return items.map((i) => ({ ...i, awaitingMe: i.userId !== actor.id && this.canAct(actor, i) }));
  }
}
