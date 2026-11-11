import { authError, forbidden, notFound, validation } from "../domain/errors";
import type { User } from "../domain/types";
import type { ServiceContext } from "./context";

export function generateTempPassword(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/**
 * Demo authentication (browser storage). Phase 2 replaces this with
 * server-side sessions and hashed passwords behind the same interface.
 */
export class AuthService {
  constructor(private readonly ctx: ServiceContext) {}

  login(email: string, password: string): User {
    const user = this.ctx.repo("users").findOne({ email: email.trim().toLowerCase() });
    if (!user || user.password !== password) throw authError("Incorrect email or password");
    if (user.status === "disabled" || user.status === "exited") throw authError("This account is no longer active");
    if (user.companyId) {
      const company = this.ctx.repo("companies").findById(user.companyId);
      if (!company) throw authError("Workspace not found");
      if (company.status === "suspended") throw authError("This workspace is suspended. Contact your provider.");
    }
    if (user.status === "invited") this.ctx.repo("users").update(user.id, { status: "active" });
    this.ctx.setSession({ userId: user.id });
    return user;
  }

  logout() {
    this.ctx.setSession(undefined);
  }

  current() {
    return this.ctx.actor();
  }

  impersonator(): User | undefined {
    const id = this.ctx.session()?.impersonatorId;
    return id ? this.ctx.repo("users").findById(id) : undefined;
  }

  /** Platform owner opens a tenant workspace as its HR admin (support access). */
  impersonate(companyId: string) {
    const actor = this.ctx.requireActor();
    const session = this.ctx.session()!;
    const ownerId = session.impersonatorId ?? actor.id;
    const owner = this.ctx.repo("users").findById(ownerId);
    if (owner?.role !== "super_admin") throw forbidden();
    const admin = this.ctx
      .repo("users")
      .findAll({ where: { companyId, role: "hr_admin" } })
      .find((u) => u.status === "active" || u.status === "invited");
    if (!admin) throw notFound("An HR admin for this company");
    this.ctx.setSession({ userId: admin.id, impersonatorId: ownerId });
  }

  stopImpersonating() {
    const s = this.ctx.session();
    if (s?.impersonatorId) this.ctx.setSession({ userId: s.impersonatorId });
  }

  changePassword(current: string, next: string) {
    const actor = this.ctx.requireActor();
    if (this.ctx.session()?.impersonatorId) throw forbidden("Not available during support access");
    if (actor.password !== current) throw authError("Current password is incorrect");
    if (next.length < 8) throw validation("Password must be at least 8 characters");
    this.ctx.repo("users").update(actor.id, { password: next, mustChangePassword: false });
    this.ctx.emit("users", "update", actor.id);
  }

  /**
   * Replaces a temporary password right after first sign-in. Only allowed
   * while the account is flagged `mustChangePassword`; the caller already
   * proved the temporary password by signing in with it.
   */
  setInitialPassword(next: string) {
    const actor = this.ctx.requireActor();
    if (this.ctx.session()?.impersonatorId) throw forbidden("Not available during support access");
    if (!actor.mustChangePassword) throw forbidden("Use change password with your current password");
    if (next.length < 8) throw validation("Password must be at least 8 characters");
    this.ctx.repo("users").update(actor.id, { password: next, mustChangePassword: false });
    this.ctx.emit("users", "update", actor.id);
  }
}
