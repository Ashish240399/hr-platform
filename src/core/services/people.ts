import { z } from "zod";
import { conflict, forbidden, limitError, notFound, validation } from "../domain/errors";
import type { Company, CompanySettings, Department, Designation, EmploymentEvent, Location, Notification, User } from "../domain/types";
import { parseCsvObjects } from "../infrastructure/csv";
import { shiftDays, today } from "../infrastructure/dates";
import { generateTempPassword } from "./auth";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

export type SafeUser = Omit<User, "password" | "sessionVersion">;

const optionalId = z.string().optional().transform((v) => v || undefined);
const optionalDate = z
  .string()
  .optional()
  .transform((v) => v || undefined)
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Invalid date");
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);

const employeeSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  email: z.email("Enter a valid email"),
  role: z.enum(["hr_admin", "manager", "finance", "recruiter", "employee"]),
  employeeCode: z.string().trim().max(20).optional(),
  departmentId: optionalId,
  designationId: optionalId,
  locationId: optionalId,
  managerId: optionalId,
  shiftId: optionalId,
  joiningDate: optionalDate,
  probationEndsAt: optionalDate,
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
  phone: z.string().trim().max(20).optional(),
  dateOfBirth: optionalDate,
  gender: z.enum(["male", "female", "other", "undisclosed"]).optional(),
  annualCtc: z.number().min(0).max(1_000_000_000).optional(),
  bankAccount: z.string().trim().max(34).optional(),
  bankName: optionalText(60),
  ifsc: z.string().trim().toUpperCase().max(11).optional().transform((v) => v || undefined)
    .refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), "IFSC looks like ABCD0123456"),
  pan: z.string().trim().toUpperCase().max(10).optional().transform((v) => v || undefined)
    .refine((v) => !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v), "PAN looks like ABCDE1234F"),
  aadhaar: z.string().optional().transform((v) => v?.replace(/\s/g, "") || undefined)
    .refine((v) => !v || /^\d{12}$/.test(v), "Aadhaar has 12 digits"),
  uan: z.string().trim().optional().transform((v) => v || undefined).refine((v) => !v || /^\d{12}$/.test(v), "UAN has 12 digits"),
  esicNumber: optionalText(17),
  emergencyContact: z.string().trim().max(120).optional(),
  personalEmail: z.email("Enter a valid personal email").optional().or(z.literal("")).transform((v) => v || undefined),
  address: optionalText(300),
  bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", ""]).optional().transform((v) => v || undefined),
  maritalStatus: z.enum(["single", "married", "other", ""]).optional().transform((v) => v || undefined),
  nomineeName: optionalText(80),
  nomineeRelation: optionalText(40),
  photoFileId: optionalId,
});
export type EmployeeInput = z.input<typeof employeeSchema>;

/** Fields an employee may edit on their own profile. */
const SELF_EDITABLE = [
  "phone", "emergencyContact", "dateOfBirth", "gender", "personalEmail", "address", "bloodGroup",
  "maritalStatus", "nomineeName", "nomineeRelation", "photoFileId",
] as const;
/** Visible only to HR, finance and the employee. */
const SENSITIVE = ["annualCtc", "bankAccount", "bankName", "ifsc", "pan", "aadhaar", "uan", "esicNumber"] as const;
const PERSONAL = ["dateOfBirth", "emergencyContact", "personalEmail", "address", "bloodGroup", "maritalStatus", "nomineeName", "nomineeRelation", "delegation"] as const;
/** Changes recorded on the employment timeline. */
const TRACKED: { field: keyof User; type: EmploymentEvent["type"]; label: string }[] = [
  { field: "designationId", type: "promotion", label: "Designation" },
  { field: "departmentId", type: "transfer", label: "Department" },
  { field: "locationId", type: "transfer", label: "Location" },
  { field: "managerId", type: "manager_change", label: "Reporting manager" },
  { field: "annualCtc", type: "salary_revision", label: "Annual CTC" },
  { field: "role", type: "role_change", label: "Role" },
];

export interface OrgNode {
  user: SafeUser;
  reports: OrgNode[];
}

export interface ImportResult {
  created: { name: string; email: string; temporaryPassword: string }[];
  errors: { row: number; email?: string; message: string }[];
}

export class EmployeeService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "employees");
  }

  /** Strips secrets always, and sensitive/personal fields unless HR / finance / self. */
  private sanitize(user: User, actor: User): SafeUser {
    const { password: _p, sessionVersion: _v, ...rest } = user;
    void _p;
    void _v;
    const full = actor.role === "hr_admin" || actor.role === "finance" || actor.id === user.id;
    if (full) return rest;
    const copy: SafeUser = { ...rest };
    for (const f of SENSITIVE) delete copy[f];
    for (const f of PERSONAL) delete copy[f];
    return copy;
  }

  private target(id: string): User {
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId()) throw notFound("Employee");
    return user;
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
    return this.sanitize(this.target(id), actor);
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
    if (actor.role === "hr_admin" || this.access.reportIds(actor.id).length > 0) return true;
    // Delegates act as approvers while someone is away.
    const d = today();
    return this.access.companyUsers().some((u) => u.delegation?.toUserId === actor.id && u.delegation.from <= d && u.delegation.to >= d);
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

  private checkPhoto(userId: string | undefined, fileId: string | undefined) {
    if (!fileId) return;
    const file = this.ctx.repo("files").findById(fileId);
    if (!file || file.companyId !== this.ctx.companyId() || file.purpose !== "avatar") throw validation("Upload a profile photo first");
    if (!file.mimeType.startsWith("image/")) throw validation("The profile photo must be an image");
    if (userId && file.subjectUserId && file.subjectUserId !== userId) throw validation("That photo belongs to someone else");
  }

  private event(userId: string, type: EmploymentEvent["type"], details: string, effectiveDate = today()) {
    this.ctx.repo("employmentEvents").create({ companyId: this.ctx.companyId(), userId, type, details, effectiveDate, byId: this.ctx.actor()?.id });
    this.ctx.emit("employmentEvents", "create");
  }

  /** Adds an employee with a one-time temporary password (shown once to HR and emailed). */
  create(input: EmployeeInput): { user: SafeUser; temporaryPassword: string } {
    const actor = this.requireHr();
    const data = parse(employeeSchema, input);
    const { remaining, limit } = this.seats();
    if (remaining <= 0) throw limitError(`Seat limit reached (${limit}). Ask your provider to upgrade the plan.`);
    const email = data.email.toLowerCase();
    if (this.ctx.repo("users").findOne({ email })) throw conflict("That email is already in use");
    this.checkManager(undefined, data.managerId);
    this.checkPhoto(undefined, data.photoFileId);
    const temporaryPassword = generateTempPassword();
    const joiningDate = data.joiningDate ?? today();
    const user = this.ctx.repo("users").create({
      ...data,
      email,
      companyId: this.ctx.companyId(),
      employeeCode: data.employeeCode || this.nextCode(),
      joiningDate,
      probationEndsAt: data.probationEndsAt ?? (data.employmentType === "intern" ? undefined : shiftDays(joiningDate, 180)),
      password: this.ctx.passwords.hash(temporaryPassword),
      status: "invited",
      mustChangePassword: true,
    });
    this.ctx.emit("users", "create", user.id);
    this.event(user.id, "joined", `Joined as ${user.role.replace("_", " ")}`, joiningDate);
    this.ctx.queueEmail(user.email, this.ctx.emails.welcome(user.name, this.ctx.company()!.name, user.email, temporaryPassword), user.companyId);
    this.audit("employee.create", "users", `Added ${user.name} (${user.role})`, user.id);
    return { user: this.sanitize(user, actor), temporaryPassword };
  }

  update(id: string, input: Partial<EmployeeInput> & { status?: User["status"] }): SafeUser {
    const actor = this.guard();
    const target = this.target(id);

    const { status, ...rest } = input;
    const data = parse(employeeSchema.partial(), rest) as Partial<User>;
    // zod defaults must not overwrite fields the caller did not send
    for (const key of Object.keys(data) as (keyof User)[]) if (!(key in rest)) delete data[key];

    if (actor.role !== "hr_admin") {
      if (actor.id !== id) throw forbidden();
      for (const key of Object.keys(data)) {
        if (!(SELF_EDITABLE as readonly string[]).includes(key)) throw forbidden("Ask HR to change this field");
      }
      if (status) throw forbidden();
    }
    if (data.email) {
      data.email = data.email.toLowerCase();
      const clash = this.ctx.repo("users").findOne({ email: data.email });
      if (clash && clash.id !== id) throw conflict("That email is already in use");
    }
    if ("managerId" in data) this.checkManager(id, data.managerId);
    if ("photoFileId" in data) this.checkPhoto(id, data.photoFileId);
    if (data.role && id === actor.id && data.role !== "hr_admin") {
      const admins = this.access.companyUsers().filter((u) => u.role === "hr_admin" && u.status !== "exited");
      if (admins.length <= 1) throw validation("A company needs at least one HR admin");
    }

    const updated = this.ctx.repo("users").update(id, status ? { ...data, status } : data);
    this.ctx.emit("users", "update", id);
    for (const t of TRACKED) {
      if (!(t.field in data) || data[t.field] === target[t.field]) continue;
      this.event(id, t.type, `${t.label}: ${this.describe(t.field, target[t.field])} → ${this.describe(t.field, data[t.field])}`);
    }
    const changedSensitive = SENSITIVE.filter((f) => f in data && data[f] !== target[f]);
    if (changedSensitive.length) this.audit("employee.sensitive", "users", `Changed ${changedSensitive.join(", ")} for ${target.name}`, id);
    if (data.role && data.role !== target.role) this.audit("employee.role", "users", `${target.name}: ${target.role} → ${data.role}`, id);
    if (status && status !== target.status) this.audit("employee.status", "users", `${target.name}: ${target.status} → ${status}`, id);
    return this.sanitize(updated, actor);
  }

  /** Human-readable value for the timeline. */
  private describe(field: keyof User, value: unknown): string {
    if (value === undefined || value === null || value === "") return "—";
    const id = String(value);
    if (field === "designationId") return this.ctx.repo("designations").findById(id)?.name ?? "—";
    if (field === "departmentId") return this.ctx.repo("departments").findById(id)?.name ?? "—";
    if (field === "locationId") return this.ctx.repo("locations").findById(id)?.name ?? "—";
    if (field === "managerId") return this.ctx.repo("users").findById(id)?.name ?? "—";
    if (field === "annualCtc") return `₹${Number(value).toLocaleString("en-IN")}`;
    return id.replace("_", " ");
  }

  resetPassword(id: string): string {
    this.requireHr();
    const target = this.target(id);
    const temporaryPassword = generateTempPassword();
    this.ctx.repo("users").update(id, {
      password: this.ctx.passwords.hash(temporaryPassword),
      mustChangePassword: true,
      sessionVersion: (target.sessionVersion ?? 0) + 1,
    });
    this.ctx.queueEmail(target.email, this.ctx.emails.welcome(target.name, this.ctx.company()!.name, target.email, temporaryPassword), target.companyId);
    this.audit("employee.password_reset", "users", `Issued a temporary password to ${target.name}`, id);
    return temporaryPassword;
  }

  /** Employment history (joining, promotions, transfers, revisions …). */
  timeline(id: string): EmploymentEvent[] {
    const actor = this.guard();
    this.target(id);
    if (!this.access.canSee(id, actor) && actor.role !== "finance") throw forbidden();
    const events = this.list("employmentEvents", { userId: id }).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || b.createdAt.localeCompare(a.createdAt));
    // Salary revisions are only for people who may see the salary.
    const seesSalary = actor.role === "hr_admin" || actor.role === "finance" || actor.id === id;
    return seesSalary ? events : events.filter((e) => e.type !== "salary_revision");
  }

  /** Employees whose probation ends within `days` (or has ended) and who are not confirmed. */
  probationsDue(days = 30): SafeUser[] {
    const actor = this.requireHr();
    const limit = shiftDays(today(), days);
    return this.access
      .companyUsers()
      .filter((u) => u.probationEndsAt && !u.confirmedAt && u.probationEndsAt <= limit && u.status !== "exited" && u.status !== "disabled")
      .sort((a, b) => a.probationEndsAt!.localeCompare(b.probationEndsAt!))
      .map((u) => this.sanitize(u, actor));
  }

  confirmProbation(id: string, note?: string): SafeUser {
    const actor = this.requireHr();
    const target = this.target(id);
    if (target.confirmedAt) throw conflict(`${target.name} is already confirmed`);
    const updated = this.ctx.repo("users").update(id, { confirmedAt: today() });
    this.ctx.emit("users", "update", id);
    this.event(id, "confirmation", note ? `Confirmed after probation: ${note}` : "Confirmed after probation");
    this.notify(id, "Probation confirmed", "Congratulations! Your employment has been confirmed.", `/app/employees/${id}`);
    this.audit("employee.confirm", "users", `Confirmed ${target.name}`, id);
    return this.sanitize(updated, actor);
  }

  extendProbation(id: string, until: string, reason: string): SafeUser {
    const actor = this.requireHr();
    const target = this.target(id);
    parse(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"), until);
    if (reason.trim().length < 5) throw validation("Add a reason (at least 5 characters)");
    if (target.probationEndsAt && until <= target.probationEndsAt) throw validation("The new date must be after the current probation end");
    const updated = this.ctx.repo("users").update(id, { probationEndsAt: until, confirmedAt: undefined });
    this.ctx.emit("users", "update", id);
    this.event(id, "probation_extended", `Probation extended to ${until}: ${reason.trim()}`);
    this.notify(id, "Probation extended", `Your probation now ends on ${until}.`, `/app/employees/${id}`);
    return this.sanitize(updated, actor);
  }

  /** Route the caller's approvals to a colleague while away. Pass null to stop. */
  setDelegation(input: { toUserId: string; from: string; to: string } | null): SafeUser {
    const actor = this.guard();
    if (input === null) {
      const u = this.ctx.repo("users").update(actor.id, { delegation: undefined });
      this.ctx.emit("users", "update", actor.id);
      return this.sanitize(u, actor);
    }
    const data = parse(z.object({ toUserId: z.string().min(1, "Pick a colleague"), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), input);
    if (data.to < data.from) throw validation("End date is before start date");
    if (data.toUserId === actor.id) throw validation("You cannot delegate to yourself");
    const delegate = this.target(data.toUserId);
    if (delegate.status === "exited" || delegate.status === "disabled") throw validation("That colleague is not active");
    if (delegate.delegation?.toUserId === actor.id && delegate.delegation.to >= data.from && delegate.delegation.from <= data.to)
      throw validation(`${delegate.name} has delegated to you for those dates`);
    const u = this.ctx.repo("users").update(actor.id, { delegation: data });
    this.ctx.emit("users", "update", actor.id);
    this.notify(delegate.id, "Approvals delegated to you", `${actor.name} delegated their approvals to you from ${data.from} to ${data.to}`, "/app");
    return this.sanitize(u, actor);
  }

  /**
   * Bulk import from CSV. Columns (header names, case-insensitive): name, email,
   * role, employee_code, department, designation, location, manager_email,
   * joining_date, employment_type, phone, annual_ctc. Departments etc. match by
   * name or code. Each valid row is created; invalid rows are reported.
   */
  importCsv(csv: string): ImportResult {
    this.requireHr();
    if (typeof csv !== "string" || !csv.trim()) throw validation("The file is empty");
    if (csv.length > 2_000_000) throw validation("The file is too large (max 2 MB)");
    const { headers, records } = parseCsvObjects(csv);
    for (const required of ["name", "email"]) if (!headers.includes(required)) throw validation(`Missing column "${required}"`);
    if (records.length > 1000) throw validation("Import at most 1000 rows at a time");
    const byName = <T extends { id: string; name: string; code?: string }>(items: T[], v: string) =>
      v ? items.find((x) => x.name.toLowerCase() === v.toLowerCase() || x.code?.toLowerCase() === v.toLowerCase())?.id : undefined;
    const departments = this.list("departments");
    const designations = this.list("designations");
    const locations = this.list("locations");
    const result: ImportResult = { created: [], errors: [] };
    const pendingManagers: { userId: string; managerEmail: string; row: number }[] = [];
    records.forEach((r, i) => {
      const row = i + 2;
      try {
        const lookups: [string, string | undefined, string][] = [
          [r.department, byName(departments, r.department), "Department"],
          [r.designation, byName(designations, r.designation), "Designation"],
          [r.location, byName(locations, r.location), "Location"],
        ];
        for (const [raw, id, label] of lookups) if (raw && !id) throw validation(`${label} "${raw}" not found`);
        const { user, temporaryPassword } = this.create({
          name: r.name,
          email: r.email,
          role: (r.role || "employee").toLowerCase().replace(/\s+/g, "_") as EmployeeInput["role"],
          employeeCode: r.employee_code || undefined,
          departmentId: lookups[0][1],
          designationId: lookups[1][1],
          locationId: lookups[2][1],
          joiningDate: r.joining_date || undefined,
          employmentType: (r.employment_type || "full_time").toLowerCase().replace(/\s+/g, "_") as EmployeeInput["employmentType"],
          phone: r.phone || undefined,
          annualCtc: r.annual_ctc ? Number(r.annual_ctc.replace(/[,₹\s]/g, "")) : undefined,
        });
        result.created.push({ name: user.name, email: user.email, temporaryPassword });
        if (r.manager_email) pendingManagers.push({ userId: user.id, managerEmail: r.manager_email.toLowerCase(), row });
      } catch (e) {
        result.errors.push({ row, email: r.email, message: e instanceof Error ? e.message : String(e) });
      }
    });
    // Second pass so managers can appear later in the same file.
    for (const p of pendingManagers) {
      const manager = this.ctx.repo("users").findOne({ email: p.managerEmail, companyId: this.ctx.companyId() });
      if (!manager) result.errors.push({ row: p.row, message: `Manager ${p.managerEmail} not found; reporting line left empty` });
      else this.ctx.repo("users").update(p.userId, { managerId: manager.id });
    }
    this.audit("employee.import", "users", `Imported ${result.created.length} employees (${result.errors.length} errors)`);
    return result;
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
  parentId: optionalId,
  costCenter: z.string().trim().max(30).optional(),
});
const designationSchema = z.object({ name: z.string().trim().min(2).max(60), level: z.number().int().min(1).max(20) });
const optionalNumber = z.number().nullish().transform((v) => (typeof v === "number" ? v : undefined));
const locationSchema = z.object({
  name: z.string().trim().min(2).max(60),
  city: z.string().trim().min(1).max(60),
  country: z.string().trim().min(1).max(60),
  latitude: optionalNumber.refine((v) => v === undefined || (v >= -90 && v <= 90), "Latitude must be between -90 and 90"),
  longitude: optionalNumber.refine((v) => v === undefined || (v >= -180 && v <= 180), "Longitude must be between -180 and 180"),
  radiusMeters: optionalNumber.refine((v) => v === undefined || (v >= 20 && v <= 50_000), "Radius must be 20 m – 50 km"),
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
    const all = this.list("departments");
    const clash = all.find((d) => d.code === data.code && d.id !== id);
    if (clash) throw conflict(`Code ${data.code} is used by ${clash.name}`);
    if (data.parentId) {
      if (!all.some((d) => d.id === data.parentId)) throw validation("Parent department not found");
      // Walk up from the new parent: reaching `id` would create a cycle.
      for (let p: string | undefined = data.parentId; p; p = all.find((d) => d.id === p)?.parentId)
        if (p === id) throw validation("A department cannot sit under itself");
    }
    return id ? this.patch("departments", id, data) : this.insert("departments", data);
  }
  removeDepartment(id: string) {
    this.requireHr();
    if (this.access.companyUsers().some((u) => u.departmentId === id && u.status !== "exited"))
      throw conflict("Move employees to another department first");
    if (this.list("departments", { parentId: id }).length) throw conflict("Move or delete its sub-departments first");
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
    const geo = [data.latitude, data.longitude, data.radiusMeters].filter((v) => v !== undefined).length;
    if (geo !== 0 && geo !== 3) throw validation("For a geo-fence set latitude, longitude and radius together");
    return id ? this.patch("locations", id, data) : this.insert("locations", data);
  }
  removeLocation(id: string) {
    this.requireHr();
    if (this.access.companyUsers().some((u) => u.locationId === id && u.status !== "exited"))
      throw conflict("This location is assigned to employees");
    this.destroy("locations", id);
  }
}

const approverRole = z.enum(["manager", "hr_admin", "finance"]);
const flow = z.array(approverRole).min(1).max(3).refine((s) => new Set(s).size === s.length, "Each approver can appear once").optional();
const settingsSchema = z.object({
  workWeek: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one working day"),
  shiftStart: z.string().regex(/^\d{2}:\d{2}$/),
  shiftEnd: z.string().regex(/^\d{2}:\d{2}$/),
  graceMinutes: z.number().int().min(0).max(180),
  currency: z.string().trim().min(3).max(3).toUpperCase(),
  timezone: z.string().trim().min(1).max(60),
  payrollDay: z.number().int().min(1).max(28),
  emailNotifications: z.boolean().optional(),
  noticePeriodDays: z.number().int().min(0).max(180).optional(),
  approvalFlows: z.object({ leave: flow, expense: flow, regularization: flow }).partial().optional(),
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
    this.audit("settings.update", "companies", "Updated work week / shift / payroll / approval settings", c.id);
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
