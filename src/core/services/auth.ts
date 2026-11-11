import { createHash, randomBytes } from "node:crypto";
import { authError, forbidden, notFound, validation } from "../domain/errors";
import type { User } from "../domain/types";
import { nowIso } from "../infrastructure/ids";
import type { ServiceContext } from "./context";

export function generateTempPassword(): string {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(12);
  let out = "";
  for (let i = 0; i < 12; i++) out += chars[bytes[i] % chars.length];
  return out;
}

const RESET_MINUTES = 30;
const MIN_PASSWORD = 8;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function checkStrength(next: string) {
  if (typeof next !== "string" || next.length < MIN_PASSWORD) throw validation(`Password must be at least ${MIN_PASSWORD} characters`);
  if (next.length > 128) throw validation("Password must be at most 128 characters");
}

/**
 * Authentication: scrypt-hashed passwords, versioned sessions (changing a
 * password signs out every other device), email password reset with
 * single-use expiring tokens, and support access for the platform owner.
 * Brute-force throttling lives in the HTTP layer (LoginThrottle).
 */
export class AuthService {
  constructor(private readonly ctx: ServiceContext) {}

  private users() {
    return this.ctx.repo("users");
  }

  private startSession(user: User, impersonatorId?: string) {
    const versionHolder = impersonatorId ? this.users().findById(impersonatorId) : user;
    this.ctx.setSession({ userId: user.id, ...(impersonatorId ? { impersonatorId } : {}), v: versionHolder?.sessionVersion ?? 0 });
  }

  login(email: string, password: string): User {
    const user = this.users().findOne({ email: String(email ?? "").trim().toLowerCase() });
    if (!user || !this.ctx.passwords.verify(String(password ?? ""), user.password)) throw authError("Incorrect email or password");
    if (user.status === "disabled" || user.status === "exited") throw authError("This account is no longer active");
    if (user.companyId) {
      const company = this.ctx.repo("companies").findById(user.companyId);
      if (!company) throw authError("Workspace not found");
      if (company.status === "suspended") throw authError("This workspace is suspended. Contact your provider.");
    }
    const patch: Partial<User> = {};
    if (user.status === "invited") patch.status = "active";
    if (this.ctx.passwords.needsRehash(user.password)) patch.password = this.ctx.passwords.hash(password);
    const current = Object.keys(patch).length ? this.users().update(user.id, patch) : user;
    this.startSession(current);
    return current;
  }

  logout() {
    this.ctx.setSession(undefined);
  }

  /** Signs out every device, including this one. */
  logoutEverywhere() {
    const actor = this.ctx.requireActor();
    this.users().update(actor.id, { sessionVersion: (actor.sessionVersion ?? 0) + 1 });
    this.ctx.setSession(undefined);
  }

  current() {
    return this.ctx.actor();
  }

  impersonator(): User | undefined {
    const id = this.ctx.session()?.impersonatorId;
    return id ? this.users().findById(id) : undefined;
  }

  /** Platform owner opens a tenant workspace as its HR admin (support access). */
  impersonate(companyId: string) {
    const actor = this.ctx.requireActor();
    const session = this.ctx.session()!;
    const ownerId = session.impersonatorId ?? actor.id;
    const owner = this.users().findById(ownerId);
    if (owner?.role !== "super_admin") throw forbidden();
    const admin = this.users()
      .findAll({ where: { companyId, role: "hr_admin" } })
      .find((u) => u.status === "active" || u.status === "invited");
    if (!admin) throw notFound("An HR admin for this company");
    this.startSession(admin, ownerId);
  }

  stopImpersonating() {
    const s = this.ctx.session();
    if (!s?.impersonatorId) return;
    const owner = this.users().findById(s.impersonatorId);
    if (owner) this.startSession(owner);
  }

  private setPassword(user: User, next: string) {
    const updated = this.users().update(user.id, {
      password: this.ctx.passwords.hash(next),
      mustChangePassword: false,
      sessionVersion: (user.sessionVersion ?? 0) + 1,
    });
    this.ctx.emit("users", "update", user.id);
    this.ctx.queueEmail(user.email, this.ctx.emails.passwordChanged(user.name), user.companyId);
    return updated;
  }

  /** Changes the password, signs out other devices and keeps this one signed in. */
  changePassword(current: string, next: string) {
    const actor = this.ctx.requireActor();
    if (this.ctx.session()?.impersonatorId) throw forbidden("Not available during support access");
    if (!this.ctx.passwords.verify(current, actor.password)) throw authError("Current password is incorrect");
    checkStrength(next);
    this.startSession(this.setPassword(actor, next));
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
    checkStrength(next);
    this.startSession(this.setPassword(actor, next));
  }

  /**
   * Emails a single-use reset link. Always succeeds, so the response never
   * reveals whether an email is registered.
   */
  requestPasswordReset(email: string): { sent: true } {
    const user = this.users().findOne({ email: String(email ?? "").trim().toLowerCase() });
    if (!user || user.status === "disabled" || user.status === "exited") return { sent: true };
    const resets = this.ctx.repo("passwordResets");
    resets.deleteWhere({ userId: user.id });
    const token = randomBytes(32).toString("base64url");
    resets.create({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000).toISOString() });
    this.ctx.queueEmail(user.email, this.ctx.emails.passwordReset(user.name, token, RESET_MINUTES), user.companyId);
    return { sent: true };
  }

  resetPassword(token: string, next: string) {
    const resets = this.ctx.repo("passwordResets");
    const record = resets.findOne({ tokenHash: sha256(String(token ?? "")) });
    if (!record || record.usedAt || record.expiresAt < nowIso()) throw validation("This reset link is invalid or has expired. Request a new one.");
    const user = this.users().findById(record.userId);
    if (!user || user.status === "disabled" || user.status === "exited") throw validation("This reset link is invalid or has expired. Request a new one.");
    checkStrength(next);
    this.setPassword(user, next);
    resets.update(record.id, { usedAt: nowIso() });
    this.ctx.setSession(undefined);
  }
}
