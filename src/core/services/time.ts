import { z } from "zod";
import { conflict, forbidden, validation } from "../domain/errors";
import type {
  AttendanceRecord,
  AttendanceStatus,
  CompanySettings,
  Holiday,
  LeaveRequest,
  LeaveType,
  Project,
  Regularization,
  TimesheetEntry,
} from "../domain/types";
import { eachDay, minutesBetween, nowTime, today, weekday } from "../infrastructure/dates";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const time = z.string().regex(/^\d{2}:\d{2}$/, "Invalid time");

function addMinutes(t: string, mins: number): string {
  const [h, m] = t.split(":").map(Number);
  const total = h * 60 + m + mins;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Pure attendance rule, shared by clock-in and regularization. */
export function deriveAttendanceStatus(
  settings: CompanySettings,
  clockIn: string,
  clockOut?: string,
): { status: AttendanceStatus; workMinutes: number } {
  const workMinutes = clockOut ? minutesBetween(clockIn, clockOut) : 0;
  const shift = minutesBetween(settings.shiftStart, settings.shiftEnd);
  if (clockOut && workMinutes < shift / 2) return { status: "half_day", workMinutes };
  const late = clockIn > addMinutes(settings.shiftStart, settings.graceMinutes);
  return { status: late ? "late" : "present", workMinutes };
}

export class AttendanceService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "attendance");
  }

  private settings() {
    return this.ctx.company()!.settings;
  }

  todayRecord(): AttendanceRecord | undefined {
    const actor = this.guard();
    return this.list("attendance", { userId: actor.id, date: today() })[0];
  }

  clockIn(note?: string): AttendanceRecord {
    const actor = this.guard();
    if (this.todayRecord()) throw conflict("You have already clocked in today");
    const clockIn = nowTime();
    const { status } = deriveAttendanceStatus(this.settings(), clockIn);
    return this.insert("attendance", {
      userId: actor.id,
      date: today(),
      clockIn,
      status,
      workMinutes: 0,
      source: "web",
      note,
    });
  }

  clockOut(): AttendanceRecord {
    this.guard();
    const rec = this.todayRecord();
    if (!rec?.clockIn) throw validation("Clock in first");
    if (rec.clockOut) throw conflict("You have already clocked out today");
    const clockOut = nowTime();
    const derived = deriveAttendanceStatus(this.settings(), rec.clockIn, clockOut);
    return this.patch("attendance", rec.id, { clockOut, ...derived });
  }

  /** Records for a month, scoped to what the caller may see. */
  month(month: string, userId?: string): AttendanceRecord[] {
    const actor = this.guard();
    const all = this.list("attendance").filter((r) => r.date.startsWith(month));
    const scoped = this.access.scope(all, actor);
    return userId ? scoped.filter((r) => r.userId === userId) : scoped;
  }

  forDate(date: string): AttendanceRecord[] {
    const actor = this.guard();
    return this.access.scope(this.list("attendance", { date }), actor);
  }

  /** HR can set a record directly (for example, mark a field visit). */
  adminMark(userId: string, date: string, status: AttendanceStatus, note?: string): AttendanceRecord {
    this.requireHr();
    parse(isoDate, date);
    const user = this.ctx.repo("users").findById(userId);
    if (!user || user.companyId !== this.ctx.companyId()) throw validation("Employee not found");
    const s = this.settings();
    const existing = this.list("attendance", { userId, date })[0];
    const data = {
      userId,
      date,
      status,
      clockIn: status === "absent" ? undefined : existing?.clockIn ?? s.shiftStart,
      clockOut: status === "absent" ? undefined : existing?.clockOut ?? s.shiftEnd,
      workMinutes: status === "absent" ? 0 : status === "half_day" ? minutesBetween(s.shiftStart, s.shiftEnd) / 2 : minutesBetween(s.shiftStart, s.shiftEnd),
      source: "admin" as const,
      note,
    };
    this.audit("attendance.admin_mark", "attendance", `Marked ${status} on ${date}`, userId);
    return existing ? this.patch("attendance", existing.id, data) : this.insert("attendance", data);
  }

  regularizations(): Regularization[] {
    const actor = this.guard();
    return this.access.scope(this.list("regularizations"), actor).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  requestRegularization(input: { date: string; clockIn: string; clockOut: string; reason: string }): Regularization {
    const actor = this.guard();
    const data = parse(
      z.object({ date: isoDate, clockIn: time, clockOut: time, reason: z.string().trim().min(5, "Add a short reason").max(300) }),
      input,
    );
    if (data.date > today()) throw validation("You can only regularize past days");
    if (data.clockOut <= data.clockIn) throw validation("Clock-out must be after clock-in");
    if (this.list("regularizations", { userId: actor.id, date: data.date, status: "pending" }).length)
      throw conflict("A request for this date is already pending");
    const req = this.insert("regularizations", { ...data, userId: actor.id, status: "pending", approverId: actor.managerId });
    if (actor.managerId) this.notify(actor.managerId, "Attendance regularization", `${actor.name} requested a correction for ${data.date}`, "/app/attendance");
    return req;
  }

  reviewRegularization(id: string, approve: boolean, note?: string): Regularization {
    const actor = this.guard();
    const req = this.get("regularizations", id);
    if (req.status !== "pending") throw conflict("This request was already reviewed");
    if (!this.access.canApproveFor(req.userId, actor)) throw forbidden();
    const updated = this.patch("regularizations", id, {
      status: approve ? "approved" : "rejected",
      reviewedBy: actor.id,
      reviewNote: note,
    });
    if (approve) {
      const derived = deriveAttendanceStatus(this.settings(), req.clockIn, req.clockOut);
      const existing = this.list("attendance", { userId: req.userId, date: req.date })[0];
      const data = { userId: req.userId, date: req.date, clockIn: req.clockIn, clockOut: req.clockOut, ...derived, source: "regularized" as const, note: req.reason };
      if (existing) this.patch("attendance", existing.id, data);
      else this.insert("attendance", data);
    }
    this.notify(req.userId, `Regularization ${updated.status}`, `Your request for ${req.date} was ${updated.status}`, "/app/attendance");
    this.audit("attendance.regularization", "regularizations", `${updated.status} for ${req.date}`, id);
    return updated;
  }
}

const leaveTypeSchema = z.object({
  name: z.string().trim().min(2).max(40),
  code: z.string().trim().min(1).max(6).toUpperCase(),
  annualQuota: z.number().min(0).max(366),
  paid: z.boolean(),
  carryForward: z.boolean(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366f1"),
});

export interface LeaveBalance {
  type: LeaveType;
  quota: number;
  used: number;
  pending: number;
  available: number;
}

export class LeaveService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "leave");
  }

  types(includeArchived = false): LeaveType[] {
    this.guard();
    return this.list("leaveTypes").filter((t) => includeArchived || !t.archived);
  }

  saveType(input: z.input<typeof leaveTypeSchema>, id?: string): LeaveType {
    this.requireHr();
    const data = parse(leaveTypeSchema, input);
    const clash = this.list("leaveTypes").find((t) => t.code === data.code && t.id !== id);
    if (clash) throw conflict(`Code ${data.code} is used by ${clash.name}`);
    return id ? this.patch("leaveTypes", id, data) : this.insert("leaveTypes", data);
  }

  /** Types with history are archived, not deleted, so past requests keep their label. */
  removeType(id: string) {
    this.requireHr();
    if (this.list("leaveRequests", { leaveTypeId: id }).length) this.patch("leaveTypes", id, { archived: true });
    else this.destroy("leaveTypes", id);
  }

  holidays(year = today().slice(0, 4)): Holiday[] {
    this.guard();
    return this.list("holidays").filter((h) => h.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date));
  }

  saveHoliday(input: { name: string; date: string; optional: boolean }, id?: string): Holiday {
    this.requireHr();
    const data = parse(z.object({ name: z.string().trim().min(2).max(60), date: isoDate, optional: z.boolean() }), input);
    const clash = this.list("holidays", { date: data.date }).find((h) => h.id !== id);
    if (clash) throw conflict(`${clash.name} is already on that date`);
    return id ? this.patch("holidays", id, data) : this.insert("holidays", data);
  }
  removeHoliday(id: string) {
    this.requireHr();
    this.destroy("holidays", id);
  }

  /** Working days in a range: skips weekly offs and mandatory holidays. */
  countDays(from: string, to: string, halfDay = false): number {
    const { workWeek } = this.ctx.company()!.settings;
    const holidays = new Set(this.list("holidays").filter((h) => !h.optional).map((h) => h.date));
    const days = eachDay(from, to).filter((d) => workWeek.includes(weekday(d)) && !holidays.has(d)).length;
    return halfDay ? Math.min(days, 0.5) : days;
  }

  balances(userId = this.guard().id, year = today().slice(0, 4)): LeaveBalance[] {
    const actor = this.guard();
    if (!this.access.canSee(userId, actor)) throw forbidden();
    const requests = this.list("leaveRequests", { userId }).filter((r) => r.from.startsWith(year));
    return this.types().map((type) => {
      const mine = requests.filter((r) => r.leaveTypeId === type.id);
      const used = mine.filter((r) => r.status === "approved").reduce((s, r) => s + r.days, 0);
      const pending = mine.filter((r) => r.status === "pending").reduce((s, r) => s + r.days, 0);
      return { type, quota: type.annualQuota, used, pending, available: Math.max(0, type.annualQuota - used - pending) };
    });
  }

  requests(): LeaveRequest[] {
    const actor = this.guard();
    return this.access.scope(this.list("leaveRequests"), actor).sort((a, b) => b.from.localeCompare(a.from));
  }

  /** Approved leave overlapping a date, visible company-wide ("who is away"). */
  onLeave(date = today()): LeaveRequest[] {
    this.guard();
    return this.list("leaveRequests", { status: "approved" }).filter((r) => r.from <= date && r.to >= date);
  }

  apply(input: { leaveTypeId: string; from: string; to: string; halfDay?: boolean; reason: string }): LeaveRequest {
    const actor = this.guard();
    const data = parse(
      z.object({
        leaveTypeId: z.string().min(1, "Pick a leave type"),
        from: isoDate,
        to: isoDate,
        halfDay: z.boolean().default(false),
        reason: z.string().trim().min(3, "Add a reason").max(300),
      }),
      input,
    );
    if (data.to < data.from) throw validation("End date is before start date");
    if (data.halfDay && data.from !== data.to) throw validation("A half day must be a single date");
    const type = this.get("leaveTypes", data.leaveTypeId);
    if (type.archived) throw validation("This leave type is no longer available");
    const days = this.countDays(data.from, data.to, data.halfDay);
    if (days <= 0) throw validation("Those dates are weekly offs or holidays");
    const overlap = this.list("leaveRequests", { userId: actor.id }).find(
      (r) => (r.status === "pending" || r.status === "approved") && r.from <= data.to && r.to >= data.from,
    );
    if (overlap) throw conflict(`You already have leave from ${overlap.from} to ${overlap.to}`);
    const balance = this.balances(actor.id, data.from.slice(0, 4)).find((b) => b.type.id === type.id)!;
    if (type.paid && days > balance.available)
      throw validation(`Only ${balance.available} day(s) of ${type.name} available`);
    const req = this.insert("leaveRequests", { ...data, userId: actor.id, days, status: "pending", approverId: actor.managerId });
    if (actor.managerId) this.notify(actor.managerId, "Leave request", `${actor.name} applied for ${days} day(s) of ${type.name}`, "/app/leave");
    return req;
  }

  review(id: string, approve: boolean, note?: string): LeaveRequest {
    const actor = this.guard();
    const req = this.get("leaveRequests", id);
    if (req.status !== "pending") throw conflict("This request was already reviewed");
    if (!this.access.canApproveFor(req.userId, actor)) throw forbidden();
    const updated = this.patch("leaveRequests", id, { status: approve ? "approved" : "rejected", reviewedBy: actor.id, reviewNote: note });
    this.notify(req.userId, `Leave ${updated.status}`, `Your leave from ${req.from} to ${req.to} was ${updated.status}`, "/app/leave");
    this.audit("leave.review", "leaveRequests", `${updated.status} ${req.days} day(s) from ${req.from}`, id);
    return updated;
  }

  cancel(id: string): LeaveRequest {
    const actor = this.guard();
    const req = this.get("leaveRequests", id);
    if (req.userId !== actor.id && actor.role !== "hr_admin") throw forbidden();
    if (req.status === "rejected" || req.status === "cancelled") throw conflict("This request is already closed");
    if (req.status === "approved" && req.from <= today() && actor.role !== "hr_admin")
      throw validation("Leave that has started can only be cancelled by HR");
    return this.patch("leaveRequests", id, { status: "cancelled" });
  }
}

const projectSchema = z.object({
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().min(1).max(10).toUpperCase(),
  client: z.string().trim().max(60).default("Internal"),
  status: z.enum(["active", "on_hold", "completed"]).default("active"),
  memberIds: z.array(z.string()).default([]),
  billable: z.boolean().default(true),
});

export class TimesheetService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "timesheets");
  }

  private canManageProjects() {
    const a = this.guard();
    return a.role === "hr_admin" || a.role === "manager";
  }

  /** HR and managers see every project; others see projects they belong to. */
  projects(): Project[] {
    const actor = this.guard();
    const all = this.list("projects").sort((a, b) => a.name.localeCompare(b.name));
    return this.canManageProjects() ? all : all.filter((p) => p.memberIds.includes(actor.id));
  }

  saveProject(input: z.input<typeof projectSchema>, id?: string): Project {
    if (!this.canManageProjects()) throw forbidden();
    const data = parse(projectSchema, input);
    const clash = this.list("projects").find((p) => p.code === data.code && p.id !== id);
    if (clash) throw conflict(`Code ${data.code} is used by ${clash.name}`);
    return id ? this.patch("projects", id, data) : this.insert("projects", data);
  }

  removeProject(id: string) {
    if (!this.canManageProjects()) throw forbidden();
    if (this.list("timesheets", { projectId: id }).length) throw conflict("This project has logged time. Mark it completed instead.");
    this.destroy("projects", id);
  }

  entries(range?: { from: string; to: string }): TimesheetEntry[] {
    const actor = this.guard();
    return this.access
      .scope(this.list("timesheets"), actor)
      .filter((e) => !range || (e.date >= range.from && e.date <= range.to))
      .sort((a, b) => b.date.localeCompare(a.date));
  }

  log(input: { projectId: string; date: string; hours: number; note?: string }): TimesheetEntry {
    const actor = this.guard();
    const data = parse(
      z.object({ projectId: z.string().min(1, "Pick a project"), date: isoDate, hours: z.number().gt(0, "Enter hours").max(24), note: z.string().trim().max(200).default("") }),
      input,
    );
    const project = this.get("projects", data.projectId);
    if (!project.memberIds.includes(actor.id)) throw forbidden("You are not a member of this project");
    if (project.status !== "active") throw validation("This project is not active");
    if (data.date > today()) throw validation("You cannot log time in the future");
    const dayTotal = this.list("timesheets", { userId: actor.id, date: data.date }).reduce((s, e) => s + e.hours, 0);
    if (dayTotal + data.hours > 24) throw validation("That is more than 24 hours in a day");
    return this.insert("timesheets", { ...data, userId: actor.id, status: "draft" });
  }

  removeEntry(id: string) {
    const actor = this.guard();
    const e = this.get("timesheets", id);
    if (e.userId !== actor.id) throw forbidden();
    if (e.status === "approved" || e.status === "submitted") throw conflict("Submitted time cannot be deleted");
    this.destroy("timesheets", id);
  }

  /** Submits all of the caller's draft or rejected entries for approval. */
  submit(): number {
    const actor = this.guard();
    const drafts = this.list("timesheets", { userId: actor.id }).filter((e) => e.status === "draft" || e.status === "rejected");
    for (const e of drafts) this.patch("timesheets", e.id, { status: "submitted" });
    if (drafts.length && actor.managerId)
      this.notify(actor.managerId, "Timesheet submitted", `${actor.name} submitted ${drafts.length} time entries`, "/app/timesheets");
    return drafts.length;
  }

  review(id: string, approve: boolean): TimesheetEntry {
    const actor = this.guard();
    const e = this.get("timesheets", id);
    if (e.status !== "submitted") throw conflict("Only submitted entries can be reviewed");
    if (!this.access.canApproveFor(e.userId, actor)) throw forbidden();
    return this.patch("timesheets", id, { status: approve ? "approved" : "rejected", reviewedBy: actor.id });
  }
}
