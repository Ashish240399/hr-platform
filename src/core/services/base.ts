import type { z } from "zod";
import { forbidden, notFound, validation } from "../domain/errors";
import type { ApprovalState, CollectionName, Collections, ModuleId, TenantEntity, User } from "../domain/types";
import type { NewEntity, Where } from "../repositories/repository";
import { AccessPolicy } from "./access";
import { ApprovalWorkflow } from "./approvals";
import type { ServiceContext } from "./context";

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) {
    const first = r.error.issues[0];
    const path = first.path.length ? `${first.path.join(".")}: ` : "";
    throw validation(`${path}${first.message}`);
  }
  return r.data;
}

type TenantCollection = {
  [K in CollectionName]: Collections[K] extends TenantEntity ? K : never;
}[CollectionName];

/**
 * Base for all tenant services. Tenant isolation lives here: every read is
 * filtered by the active company and every write is stamped with it, so a
 * page can never leak data between tenants. `guard()` applies the plan and
 * role gate for the module the service belongs to.
 */
export abstract class TenantService {
  protected readonly access: AccessPolicy;
  protected readonly approvals: ApprovalWorkflow;

  constructor(protected readonly ctx: ServiceContext, protected readonly moduleId: ModuleId) {
    this.access = new AccessPolicy(ctx);
    this.approvals = new ApprovalWorkflow(ctx, this.access);
  }

  protected guard() {
    return this.ctx.requireModule(this.moduleId);
  }

  protected list<K extends TenantCollection>(name: K, where: Where<Collections[K]> = {}): Collections[K][] {
    const repo = this.ctx.repo(name);
    return repo.findAll({ where: { ...where, companyId: this.ctx.companyId() } as Where<Collections[K]> });
  }

  protected get<K extends TenantCollection>(name: K, id: string): Collections[K] {
    const item = this.ctx.repo(name).findById(id);
    if (!item || (item as TenantEntity).companyId !== this.ctx.companyId()) throw notFound("Record");
    return item;
  }

  protected insert<K extends TenantCollection>(
    name: K,
    data: Omit<NewEntity<Collections[K]>, "companyId">,
  ): Collections[K] {
    const created = this.ctx
      .repo(name)
      .create({ ...data, companyId: this.ctx.companyId() } as unknown as NewEntity<Collections[K]>);
    this.ctx.emit(name, "create", created.id);
    return created;
  }

  protected patch<K extends TenantCollection>(name: K, id: string, patch: Partial<Collections[K]>): Collections[K] {
    this.get(name, id);
    const { companyId: _c, id: _i, ...safe } = patch as Partial<TenantEntity>;
    void _c;
    void _i;
    const updated = this.ctx.repo(name).update(id, safe as Partial<Collections[K]>);
    this.ctx.emit(name, "update", id);
    return updated;
  }

  protected destroy<K extends TenantCollection>(name: K, id: string) {
    this.get(name, id);
    this.ctx.repo(name).delete(id);
    this.ctx.emit(name, "delete", id);
  }

  /**
   * Records the caller may see (their scope) plus requests waiting on them
   * from outside it, e.g. approvals delegated to them while a manager is away.
   */
  protected visibleOrActionable<T extends { id: string; userId: string; status: string; approval?: ApprovalState }>(all: T[], actor: User): T[] {
    const visible = this.access.scope(all, actor);
    const ids = new Set(visible.map((v) => v.id));
    return [...visible, ...all.filter((i) => !ids.has(i.id) && this.approvals.canAct(actor, i))];
  }

  protected requireHr() {
    const a = this.guard();
    if (a.role !== "hr_admin") throw forbidden("Only HR admins can do this");
    return a;
  }

  /** In-app notification, mirrored by email unless the company switched emails off. */
  protected notify(userId: string, title: string, body: string, link?: string) {
    if (userId === this.ctx.actor()?.id) return;
    const companyId = this.ctx.companyId();
    this.ctx.repo("notifications").create({ companyId, userId, title, body, link, read: false });
    this.ctx.emit("notifications", "create");
    if (this.ctx.company()?.settings.emailNotifications === false) return;
    const user = this.ctx.repo("users").findById(userId);
    if (user && user.status !== "exited" && user.status !== "disabled")
      this.ctx.queueEmail(user.email, this.ctx.emails.notification(title, body, link), companyId);
  }

  /** Notifies several people at once (e.g. every HR admin). */
  protected notifyMany(userIds: string[], title: string, body: string, link?: string) {
    for (const id of new Set(userIds)) this.notify(id, title, body, link);
  }

  protected audit(action: string, entity: string, details: string, entityId?: string) {
    this.ctx.repo("audit").create({
      companyId: this.ctx.companyId(),
      actorId: this.ctx.session()?.impersonatorId ?? this.ctx.requireActor().id,
      action,
      entity,
      entityId,
      details,
    });
    this.ctx.emit("audit", "create");
  }
}
