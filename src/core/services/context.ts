import { authError, forbidden } from "../domain/errors";
import type { CollectionName, Collections, Company, ModuleId, Plan, Role, User } from "../domain/types";
import type { EventBus } from "../infrastructure/event-bus";
import type { PasswordHasher } from "../infrastructure/password-hasher";
import type { SessionStore } from "../infrastructure/session-store";
import { ModuleCatalog } from "../modules/catalog";
import { EmailTemplates, type EmailContent } from "../notifications/email-templates";
import type { RepositoryFactory } from "../repositories/key-value-repository";
import type { IRepository } from "../repositories/repository";

export interface SessionData {
  userId: string;
  /** Set while the platform owner has opened a tenant workspace. */
  impersonatorId?: string;
  /** Must equal the user's `sessionVersion`; bumped to sign out everywhere. */
  v?: number;
}

export interface ContextOptions {
  passwords: PasswordHasher;
  /** Public base URL used in email links. */
  appUrl: string;
}

/**
 * Everything a service needs: repositories, the event bus, the identity of
 * the caller, password hashing and the email outbox. Tenant id and role
 * always come from here, never from the UI.
 */
export class ServiceContext {
  readonly passwords: PasswordHasher;
  readonly emails: EmailTemplates;

  constructor(
    public readonly repos: RepositoryFactory,
    public readonly bus: EventBus,
    private readonly sessions: SessionStore,
    options: ContextOptions,
  ) {
    this.passwords = options.passwords;
    this.emails = new EmailTemplates(options.appUrl);
  }

  repo<K extends CollectionName>(name: K): IRepository<Collections[K]> {
    return this.repos.get(name);
  }

  session(): SessionData | undefined {
    const raw = this.sessions.read();
    if (!raw) return undefined;
    try {
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object") throw new Error("Invalid session");
      const session = value as Record<string, unknown>;
      if (typeof session.userId !== "string" || !session.userId.trim()) throw new Error("Invalid session");
      if (session.impersonatorId !== undefined && (typeof session.impersonatorId !== "string" || !session.impersonatorId.trim()))
        throw new Error("Invalid session");
      if (session.v !== undefined && typeof session.v !== "number") throw new Error("Invalid session");
      return {
        userId: session.userId,
        ...(typeof session.impersonatorId === "string" ? { impersonatorId: session.impersonatorId } : {}),
        ...(typeof session.v === "number" ? { v: session.v } : {}),
      };
    } catch {
      this.sessions.write(null);
      return undefined;
    }
  }
  setSession(s: SessionData | undefined) {
    this.sessions.write(s ? JSON.stringify(s) : null);
    this.bus.emit({ collection: "*", type: "reset" });
  }

  actor(): User | undefined {
    const s = this.session();
    if (!s) return undefined;
    const user = this.repo("users").findById(s.userId);
    if (!user || user.status === "disabled" || user.status === "exited") return undefined;
    // Support sessions are tied to the owner's version, so check the impersonator instead.
    const versionHolder = s.impersonatorId ? this.repo("users").findById(s.impersonatorId) : user;
    if ((versionHolder?.sessionVersion ?? 0) !== (s.v ?? 0)) return undefined;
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

  /**
   * Queues an email in the outbox. It is written in the same unit of work as
   * the data change and only sent after the change commits.
   */
  queueEmail(to: string | undefined, content: EmailContent, companyId?: string) {
    if (!to) return;
    this.repo("outbox").create({ ...content, to, companyId, status: "queued", attempts: 0 });
  }

  emit(collection: CollectionName, type: "create" | "update" | "delete", id?: string) {
    this.bus.emit({ collection, type, id });
  }
}
