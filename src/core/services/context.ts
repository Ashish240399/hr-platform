import { authError, forbidden } from "../domain/errors";
import type { CollectionName, Collections, Company, ModuleId, Plan, Role, User } from "../domain/types";
import type { EventBus } from "../infrastructure/event-bus";
import type { KeyValueStore } from "../infrastructure/kv-store";
import { ModuleCatalog } from "../modules/catalog";
import type { RepositoryFactory } from "../repositories/key-value-repository";
import type { IRepository } from "../repositories/repository";

export interface SessionData {
  userId: string;
  /** Set while the platform owner has opened a tenant workspace. */
  impersonatorId?: string;
}

const SESSION_KEY = "session";

/**
 * Everything a service needs: repositories, the event bus and the identity of
 * the caller. Tenant id and role always come from here, never from the UI.
 */
export class ServiceContext {
  constructor(
    public readonly repos: RepositoryFactory,
    public readonly bus: EventBus,
    private readonly store: KeyValueStore,
  ) {}

  repo<K extends CollectionName>(name: K): IRepository<Collections[K]> {
    return this.repos.get(name);
  }

  session(): SessionData | undefined {
    const raw = this.store.get(SESSION_KEY);
    if (!raw) return undefined;
    try {
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object") throw new Error("Invalid session");
      const session = value as Record<string, unknown>;
      if (typeof session.userId !== "string" || !session.userId.trim()) throw new Error("Invalid session");
      if (session.impersonatorId !== undefined && (typeof session.impersonatorId !== "string" || !session.impersonatorId.trim()))
        throw new Error("Invalid session");
      return {
        userId: session.userId,
        ...(typeof session.impersonatorId === "string" ? { impersonatorId: session.impersonatorId } : {}),
      };
    } catch {
      this.store.remove(SESSION_KEY);
      return undefined;
    }
  }
  setSession(s: SessionData | undefined) {
    if (s) this.store.set(SESSION_KEY, JSON.stringify(s));
    else this.store.remove(SESSION_KEY);
    this.bus.emit({ collection: "*", type: "reset" });
  }

  actor(): User | undefined {
    const s = this.session();
    if (!s) return undefined;
    const user = this.repo("users").findById(s.userId);
    if (!user || user.status === "disabled" || user.status === "exited") return undefined;
    return user;
  }

  requireActor(): User {
    const a = this.actor();
    if (!a) throw authError("Please sign in");
    return a;
  }

  requireRole(...roles: Role[]): User {
    const a = this.requireActor();
    if (!roles.includes(a.role)) throw forbidden();
    return a;
  }

  company(): Company | undefined {
    const a = this.actor();
    return a?.companyId ? this.repo("companies").findById(a.companyId) : undefined;
  }

  companyId(): string {
    const id = this.actor()?.companyId;
    if (!id) throw forbidden("No active company");
    return id;
  }

  plan(company = this.company()): Plan | undefined {
    return company ? this.repo("plans").findById(company.planId) : undefined;
  }

  /** Modules the active tenant actually has (plan ∩ enabled ∪ add-ons). */
  effectiveModules(): ModuleId[] {
    const c = this.company();
    return c ? ModuleCatalog.effective(c, this.plan(c)) : [];
  }

  canAccess(id: ModuleId): boolean {
    const a = this.actor();
    const c = this.company();
    if (!a || !c || c.status === "suspended") return false;
    return this.effectiveModules().includes(id) && ModuleCatalog.roleCanUse(id, a.role);
  }

  /** Plan and role gate. Called by every tenant service method. */
  requireModule(id: ModuleId): User {
    const a = this.requireActor();
    const c = this.company();
    if (!c) throw forbidden("No active company");
    if (c.status === "suspended") throw forbidden("This workspace is suspended. Contact your provider.");
    if (!this.effectiveModules().includes(id))
      throw forbidden(`${ModuleCatalog.get(id).name} is not included in your plan`);
    if (!ModuleCatalog.roleCanUse(id, a.role)) throw forbidden();
    return a;
  }

  emit(collection: CollectionName, type: "create" | "update" | "delete", id?: string) {
    this.bus.emit({ collection, type, id });
  }
}
