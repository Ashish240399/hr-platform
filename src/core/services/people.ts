import { z } from "zod";
import { conflict, forbidden, limitError, notFound, validation } from "../domain/errors";
import type { Company, CompanySettings, Department, Designation, Location, Notification, User } from "../domain/types";
import { today } from "../infrastructure/dates";
import { generateTempPassword } from "./auth";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

export type SafeUser = Omit<User, "password">;

const optionalId = z.string().optional().transform((v) => v || undefined);
const optionalDate = z
  .string()
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Invalid date");

const employeeSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  email: z.email("Enter a valid email"),
  role: z.enum(["hr_admin", "manager", "finance", "recruiter", "employee"]),
  employeeCode: z.string().trim().max(20).optional(),
  departmentId: optionalId,
  designationId: optionalId,
  locationId: optionalId,
  managerId: optionalId,
  joiningDate: optionalDate,
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
  phone: z.string().trim().max(20).optional(),
  dateOfBirth: optionalDate,
  gender: z.enum(["male", "female", "other", "undisclosed"]).optional(),
  annualCtc: z.number().min(0).max(1_000_000_000).optional(),
  bankAccount: z.string().trim().max(34).optional(),
  pan: z.string().trim().max(20).optional(),
  emergencyContact: z.string().trim().max(120).optional(),
});
export type EmployeeInput = z.input<typeof employeeSchema>;

const SELF_EDITABLE = ["phone", "emergencyContact", "dateOfBirth", "gender"] as const;
const SENSITIVE = ["annualCtc", "bankAccount", "pan"] as const;

export interface OrgNode {
  user: SafeUser;
  reports: OrgNode[];
}

export class EmployeeService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "employees");
  }

  /** Strips the password always, and sensitive fields unless HR / finance / self. */
  private sanitize(user: User, actor: User): SafeUser {
    const { password: _p, ...rest } = user;
    void _p;
    const full = actor.role === "hr_admin" || actor.role === "finance" || actor.id === user.id;
    if (full) return rest;
    const copy: SafeUser = { ...rest };
    for (const f of SENSITIVE) delete copy[f];
    delete copy.dateOfBirth;
    delete copy.emergencyContact;
    return copy;
  }

  /** Company directory (everyone sees basic details). */
  directory(includeExited = false): SafeUser[] {
    const actor = this.guard();
    return this.access
      .companyUsers()
      .filter((u) => includeExited || (u.status !== "exited" && u.status !== "disabled"))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((u) => this.sanitize(u, actor));
  }

  profile(id: string): SafeUser {
    const actor = this.guard();
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId()) throw notFound("Employee");
    return this.sanitize(user, actor);
  }

  /** People whose records the caller manages (self excluded). */
  team(): SafeUser[] {
    const actor = this.guard();
    const ids = new Set(this.access.visibleUserIds(actor));
    return this.directory().filter((u) => ids.has(u.id) && u.id !== actor.id);
  }

  isManagerOfAnyone(): boolean {
    const actor = this.ctx.actor();
    if (!actor?.companyId) return false;
    return actor.role === "hr_admin" || this.access.reportIds(actor.id).length > 0;
  }

  seats() {
    const used = this.access.companyUsers().filter((u) => u.status !== "exited" && u.status !== "disabled").length;
    const limit = this.ctx.plan()?.seatLimit ?? 0;
    return { used, limit, remaining: Math.max(0, limit - used) };
  }

  private nextCode(): string {
    const max = this.access
      .companyUsers()
      .map((u) => Number(u.employeeCode?.replace(/\D/g, "") ?? 0))
      .reduce((a, b) => Math.max(a, b), 0);
    return `EMP${String(max + 1).padStart(3, "0")}`;
  }

  private checkManager(userId: string | undefined, managerId: string | undefined) {
    if (!managerId) return;
    const manager = this.ctx.repo("users").findById(managerId);
    if (!manager || manager.companyId !== this.ctx.companyId()) throw validation("Manager not found");
    if (userId && (managerId === userId || this.access.reportIds(userId).includes(managerId)))
      throw validation("That would create a loop in the reporting line");
  }

  /** Adds an employee with a one-time temporary password (shown once to HR). */
  create(input: EmployeeInput): { user: SafeUser; temporaryPassword: string } {
    const actor = this.requireHr();
    const data = parse(employeeSchema, input);
    const { remaining, limit } = this.seats();
    if (remaining <= 0)
      throw limitError(`Seat limit reached (${limit}). Ask your provider to upgrade the plan.`);
    const email = data.email.toLowerCase();
    if (this.ctx.repo("users").findOne({ email })) throw conflict("That email is already in use");
    this.checkManager(undefined, data.managerId);
    const temporaryPassword = generateTempPassword();
    const user = this.ctx.repo("users").create({
      ...data,
      email,
      companyId: this.ctx.companyId(),
      employeeCode: data.employeeCode || this.nextCode(),
      joiningDate: data.joiningDate ?? today(),
      password: temporaryPassword,
      status: "invited",
      mustChangePassword: true,
    });
    this.ctx.emit("users", "create", user.id);
    this.audit("employee.create", "users", `Added ${user.name} (${user.role})`, user.id);
    return { user: this.sanitize(user, actor), temporaryPassword };
  }

  update(id: string, input: Partial<EmployeeInput> & { status?: User["status"] }): SafeUser {
    const actor = this.guard();
    const target = this.ctx.repo("users").findById(id);
    if (!target || target.companyId !== this.ctx.companyId()) throw notFound("Employee");

    const { status, ...rest } = input;
    const data = parse(employeeSchema.partial(), rest) as Partial<User>;
    // zod defaults must not overwrite fields the caller did not send
    for (const key of Object.keys(data) as (keyof User)[]) if (!(key in rest)) delete data[key];

    if (actor.role !== "hr_admin") {
      if (actor.id !== id) throw forbidden();
      for (const key of Object.keys(data)) {
        if (!(SELF_EDITABLE as readonly string[]).includes(key))
          throw forbidden("Ask HR to change this field");
      }
      if (status) throw forbidden();
    }
    if (data.email) {
      data.email = data.email.toLowerCase();
      const clash = this.ctx.repo("users").findOne({ email: data.email });
      if (clash && clash.id !== id) throw conflict("That email is already in use");
    }
    if ("managerId" in data) this.checkManager(id, data.managerId);
    if (data.role && id === actor.id && data.role !== "hr_admin") {
      const admins = this.access.companyUsers().filter((u) => u.role === "hr_admin" && u.status !== "exited");
      if (admins.length <= 1) throw validation("A company needs at least one HR admin");
    }

    const updated = this.ctx.repo("users").update(id, status ? { ...data, status } : data);
    this.ctx.emit("users", "update", id);
    const changedSensitive = SENSITIVE.filter((f) => f in data && data[f] !== target[f]);
    if (changedSensitive.length) this.audit("employee.sensitive", "users", `Changed ${changedSensitive.join(", ")} for ${target.name}`, id);
    if (data.role && data.role !== target.role) this.audit("employee.role", "users", `${target.name}: ${target.role} → ${data.role}`, id);
    if (status && status !== target.status) this.audit("employee.status", "users", `${target.name}: ${target.status} → ${status}`, id);
    return this.sanitize(updated, actor);
  }

  resetPassword(id: string): string {
    this.requireHr();
    const target = this.ctx.repo("users").findById(id);
    if (!target || target.companyId !== this.ctx.companyId()) throw notFound("Employee");
    const temporaryPassword = generateTempPassword();
    this.ctx.repo("users").update(id, { password: temporaryPassword, mustChangePassword: true });
    this.audit("employee.password_reset", "users", `Issued a temporary password to ${target.name}`, id);
    return temporaryPassword;
  }

  orgChart(): OrgNode[] {
    const users = this.directory();
    const ids = new Set(users.map((u) => u.id));
    const build = (u: SafeUser, seen: Set<string>): OrgNode => ({
      user: u,
      reports: users
        .filter((r) => r.managerId === u.id && !seen.has(r.id))
        .map((r) => build(r, new Set([...seen, r.id]))),
    });
    return users.filter((u) => !u.managerId || !ids.has(u.managerId)).map((u) => build(u, new Set([u.id])));
  }
}

const deptSchema = z.object({
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().min(1).max(10).toUpperCase(),
  headId: optionalId,
  costCenter: z.string().trim().max(30).optional(),
});
const designationSchema = z.object({ name: z.string().trim().min(2).max(60), level: z.number().int().min(1).max(20) });
const locationSchema = z.object({
  name: z.string().trim().min(2).max(60),
  city: z.string().trim().min(1).max(60),
  country: z.string().trim().min(1).max(60),
});

export class OrganizationService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "organization");
  }

  departments(): Department[] {
    this.guard();
    return this.list("departments").sort((a, b) => a.name.localeCompare(b.name));
  }
  designations(): Designation[] {
    this.guard();
    return this.list("designations").sort((a, b) => a.level - b.level);
  }
  locations(): Location[] {
    this.guard();
    return this.list("locations").sort((a, b) => a.name.localeCompare(b.name));
  }

  saveDepartment(input: z.input<typeof deptSchema>, id?: string): Department {
    this.requireHr();
    const data = parse(deptSchema, input);
    const clash = this.list("departments").find((d) => d.code === data.code && d.id !== id);
    if (clash) throw conflict(`Code ${data.code} is used by ${clash.name}`);
    return id ? this.patch("departments", id, data) : this.insert("departments", data);
  }
  removeDepartment(id: string) {
    this.requireHr();
    if (this.access.companyUsers().some((u) => u.departmentId === id && u.status !== "exited"))
      throw conflict("Move employees to another department first");
    this.destroy("departments", id);
  }

  saveDesignation(input: z.input<typeof designationSchema>, id?: string): Designation {
    this.requireHr();
    const data = parse(designationSchema, input);
    return id ? this.patch("designations", id, data) : this.insert("designations", data);
  }
  removeDesignation(id: string) {
    this.requireHr();
    if (this.access.companyUsers().some((u) => u.designationId === id && u.status !== "exited"))
      throw conflict("This designation is assigned to employees");
    this.destroy("designations", id);
  }

  saveLocation(input: z.input<typeof locationSchema>, id?: string): Location {
    this.requireHr();
    const data = parse(locationSchema, input);
    return id ? this.patch("locations", id, data) : this.insert("locations", data);
  }
  removeLocation(id: string) {
    this.requireHr();
    if (this.access.companyUsers().some((u) => u.locationId === id && u.status !== "exited"))
      throw conflict("This location is assigned to employees");
    this.destroy("locations", id);
  }
}

const settingsSchema = z.object({
  workWeek: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one working day"),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().int().min(0).max(180),
  currency: z.string().trim().min(3).max(3).toUpperCase(),
  timezone: z.string().trim().min(1).max(60),
  payrollDay: z.number().int().min(1).max(28),
});

/** Company settings and notifications: always available, not plan-gated. */
export class WorkspaceService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "dashboard");
  }

  company(): Company {
    this.guard();
    return this.ctx.company()!;
  }

  updateSettings(input: CompanySettings): Company {
    this.requireHr();
    const data = parse(settingsSchema, input);
    if (data.shiftEnd <= data.shiftStart) throw validation("Shift end must be after shift start");
    const c = this.ctx.repo("companies").update(this.ctx.companyId(), { settings: data });
    this.ctx.emit("companies", "update", c.id);
    this.audit("settings.update", "companies", "Updated work week / shift / payroll settings", c.id);
    return c;
  }

  notifications(): Notification[] {
    const actor = this.guard();
    return this.list("notifications", { userId: actor.id }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  markNotificationsRead() {
    const actor = this.guard();
    for (const n of this.list("notifications", { userId: actor.id, read: false }))
      this.ctx.repo("notifications").update(n.id, { read: true });
    this.ctx.emit("notifications", "update");
  }
}
