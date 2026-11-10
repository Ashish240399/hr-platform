import type { User } from "../domain/types";
import type { ServiceContext } from "./context";

/**
 * Record-level scoping shared by all services.
 * HR admin: whole company. Manager: self + reporting tree. Others: self.
 */
export class AccessPolicy {
  constructor(private readonly ctx: ServiceContext) {}

  companyUsers(): User[] {
    return this.ctx.repo("users").findAll({ where: { companyId: this.ctx.companyId() } });
  }

  isHr(actor: User = this.ctx.requireActor()) {
    return actor.role === "hr_admin";
  }
  isFinance(actor: User = this.ctx.requireActor()) {
    return actor.role === "finance" || actor.role === "hr_admin";
  }

  /** Direct and indirect reports of `managerId`. */
  reportIds(managerId: string, users = this.companyUsers()): string[] {
    const out: string[] = [];
    const seen = new Set<string>([managerId]);
    const queue = [managerId];
    while (queue.length) {
      const current = queue.shift()!;
      for (const u of users) {
        if (u.managerId === current && !seen.has(u.id)) {
          seen.add(u.id);
          out.push(u.id);
          queue.push(u.id);
        }
      }
    }
    return out;
  }

  /** Users whose records the actor may see. */
  visibleUserIds(actor: User = this.ctx.requireActor()): string[] {
    const users = this.companyUsers();
    if (this.isHr(actor)) return users.map((u) => u.id);
    return [actor.id, ...this.reportIds(actor.id, users)];
  }

  canSee(userId: string, actor: User = this.ctx.requireActor()) {
    return this.visibleUserIds(actor).includes(userId);
  }

  /** Users the actor approves for: HR approves everyone, others their reports. */
  canApproveFor(userId: string, actor: User = this.ctx.requireActor()) {
    if (userId === actor.id) return this.isHr(actor);
    if (this.isHr(actor)) return true;
    return this.reportIds(actor.id).includes(userId);
  }

  /** Scopes a tenant list to records about visible users. */
  scope<T extends { userId: string }>(items: T[], actor: User = this.ctx.requireActor()): T[] {
    if (this.isHr(actor)) return items;
    const ids = new Set(this.visibleUserIds(actor));
    return items.filter((i) => ids.has(i.userId));
  }
}
