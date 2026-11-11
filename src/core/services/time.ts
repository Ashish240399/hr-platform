import { z } from "zod";
import { conflict, forbidden, validation } from "../domain/errors";
import type {
  AttendanceRecord,
  AttendanceStatus,
  CompOff,
  Holiday,
  LeaveRequest,
  LeaveType,
  Project,
  Regularization,
  Shift,
  TimesheetEntry,
  User,
} from "../domain/types";
import { daysBetween, eachDay, nowTime, shiftDays, today, weekday } from "../infrastructure/dates";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const time = z.string().regex(/^\d{2}:\d{2}$/, "Invalid time");

const toMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
/** Minutes from `start` to `end`, wrapping past midnight (night shifts). */
export function minutesAcross(start: string, end: string): number {
  const d = toMinutes(end) - toMinutes(start);
  return d >= 0 ? d : d + 24 * 60;
}

export interface ShiftRule {
  shiftStart: string;
  shiftEnd: string;
  graceMinutes: number;
}

/**
 * Pure attendance rule, shared by clock-in and regularization. Works for
 * night shifts: lateness is measured forwards from the shift start, and an
 * arrival up to 12 h before the start counts as early, not late.
 */
export function deriveAttendanceStatus(
  rule: ShiftRule,
  clockIn: string,
  clockOut?: string,
): { status: AttendanceStatus; workMinutes: number; overtimeMinutes: number } {
  const shift = minutesAcross(rule.shiftStart, rule.shiftEnd) || 24 * 60;
  const workMinutes = clockOut ? minutesAcross(clockIn, clockOut) : 0;
  const overtimeMinutes = clockOut ? Math.max(0, workMinutes - shift) : 0;
  if (clockOut && workMinutes < shift / 2) return { status: "half_day", workMinutes, overtimeMinutes };
  const lateness = (toMinutes(clockIn) - toMinutes(rule.shiftStart) + 24 * 60) % (24 * 60);
  const late = lateness > rule.graceMinutes && lateness < 12 * 60;
  return { status: late ? "late" : "present", workMinutes, overtimeMinutes };
}

/** Great-circle distance in metres. */
export function distanceMeters(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export interface GeoPosition {
  latitude: number;
  longitude: number;
  accuracy?: number;
}

const shiftSchema = z.object({
  name: z.string().trim().min(2).max(40),
  start: time,
  end: time,
  graceMinutes: z.number().int().min(0).max(180).default(15),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0ea5e9"),
});

export class AttendanceService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "attendance");
  }

  /** The user's shift, or the company default. */
  ruleFor(user: User): ShiftRule & { shiftId?: string; name: string } {
    const shift = user.shiftId ? this.ctx.repo("shifts").findById(user.shiftId) : undefined;
    if (shift && shift.companyId === this.ctx.companyId())
      return { shiftStart: shift.start, shiftEnd: shift.end, graceMinutes: shift.graceMinutes, shiftId: shift.id, name: shift.name };
    const s = this.ctx.company()!.settings;
    return { shiftStart: s.shiftStart, shiftEnd: s.shiftEnd, graceMinutes: s.graceMinutes, name: "General" };
  }

  private user(id: string): User {
    const user = this.ctx.repo("users").findById(id);
    if (!user || user.companyId !== this.ctx.companyId()) throw validation("Employee not found");
    return user;
  }

  /* Shifts --------------------------------------------------------------- */

  shifts(): Shift[] {
    this.guard();
    return this.list("shifts").sort((a, b) => a.start.localeCompare(b.start));
  }

  myShift() {
    const actor = this.guard();
    return this.ruleFor(actor);
  }

  saveShift(input: z.input<typeof shiftSchema>, id?: string): Shift {
    this.requireHr();
    const data = parse(shiftSchema, input);
    if (data.start === data.end) throw validation("Start and end cannot be the same");
    const clash = this.list("shifts").find((s) => s.name.toLowerCase() === data.name.toLowerCase() && s.id !== id);
    if (clash) throw conflict(`A shift called ${clash.name} already exists`);
    return id ? this.patch("shifts", id, data) : this.insert("shifts", data);
  }

  removeShift(id: string) {
    this.requireHr();
    this.get("shifts", id);
    if (this.access.companyUsers().some((u) => u.shiftId === id && u.status !== "exited")) throw conflict("Move employees to another shift first");
    this.destroy("shifts", id);
  }

  /** Assigns a shift (or the company default when shiftId is null) to employees. */
  assignShift(userIds: string[], shiftId: string | null): number {
    this.requireHr();
    if (shiftId) this.get("shifts", shiftId);
    for (const id of userIds) {
      this.user(id);
      this.ctx.repo("users").update(id, { shiftId: shiftId ?? undefined });
    }
    this.ctx.emit("users", "update");
    this.audit("attendance.shift", "users", `Assigned ${userIds.length} employee(s) to ${shiftId ? this.get("shifts", shiftId).name : "the default shift"}`);
    return userIds.length;
  }

  /* Clock in / out ------------------------------------------------------- */

  todayRecord(): AttendanceRecord | undefined {
    const actor = this.guard();
    return this.list("attendance", { userId: actor.id, date: today() })[0] ?? this.openNightShift(actor);
  }

  /** A night-shift record from yesterday that has not been clocked out yet. */
  private openNightShift(actor: User): AttendanceRecord | undefined {
    const rule = this.ruleFor(actor);
    if (toMinutes(rule.shiftEnd) > toMinutes(rule.shiftStart)) return undefined;
    const rec = this.list("attendance", { userId: actor.id, date: shiftDays(today(), -1) })[0];
    return rec && rec.clockIn && !rec.clockOut ? rec : undefined;
  }

  /** Geo-fence check against the employee's work location, when it has one. */
  private checkGeoFence(actor: User, position?: GeoPosition) {
    const loc = actor.locationId ? this.ctx.repo("locations").findById(actor.locationId) : undefined;
    if (!loc || loc.latitude === undefined || loc.longitude === undefined || !loc.radiusMeters) return;
    if (!position || typeof position.latitude !== "number" || typeof position.longitude !== "number")
      throw forbidden(`Clock-in at ${loc.name} needs your location. Allow location access and try again.`);
    const distance = distanceMeters({ latitude: loc.latitude, longitude: loc.longitude }, position);
    const slack = Math.min(Math.max(position.accuracy ?? 0, 0), 100);
    if (distance > loc.radiusMeters + slack)
      throw forbidden(`You are ${distance} m from ${loc.name}. Clock in within ${loc.radiusMeters} m or raise a regularization.`);
  }

  clockIn(note?: string, position?: GeoPosition): AttendanceRecord {
    const actor = this.guard();
    if (this.list("attendance", { userId: actor.id, date: today() })[0]) throw conflict("You have already clocked in today");
    this.checkGeoFence(actor, position);
    const clockIn = nowTime();
    const rule = this.ruleFor(actor);
    const { status } = deriveAttendanceStatus(rule, clockIn);
    return this.insert("attendance", {
      userId: actor.id,
      date: today(),
      clockIn,
      status,
      workMinutes: 0,
      overtimeMinutes: 0,
      shiftId: rule.shiftId,
      clockInLat: position?.latitude,
      clockInLng: position?.longitude,
      source: "web",
      note,
    });
  }

  clockOut(): AttendanceRecord {
    const actor = this.guard();
    const rec = this.todayRecord();
    if (!rec?.clockIn) throw validation("Clock in first");
    if (rec.clockOut) throw conflict("You have already clocked out today");
    const clockOut = nowTime();
    const derived = deriveAttendanceStatus(this.ruleFor(actor), rec.clockIn, clockOut);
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
    const user = this.user(userId);
    const rule = this.ruleFor(user);
    const shift = minutesAcross(rule.shiftStart, rule.shiftEnd);
    const existing = this.list("attendance", { userId, date })[0];
    const data = {
      userId,
      date,
      status,
      clockIn: status === "absent" ? undefined : existing?.clockIn ?? rule.shiftStart,
      clockOut: status === "absent" ? undefined : existing?.clockOut ?? rule.shiftEnd,
      workMinutes: status === "absent" ? 0 : status === "half_day" ? shift / 2 : shift,
      overtimeMinutes: 0,
      shiftId: rule.shiftId,
      source: "admin" as const,
      note,
    };
    this.audit("attendance.admin_mark", "attendance", `Marked ${status} on ${date}`, userId);
    return existing ? this.patch("attendance", existing.id, data) : this.insert("attendance", data);
  }

  /* Regularization --------------------------------------------------------- */

  regularizations(): Regularization[] {
    const actor = this.guard();
    const items = this.visibleOrActionable(this.list("regularizations"), actor).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return this.approvals.annotate(items, actor);
  }

  requestRegularization(input: { date: string; clockIn: string; clockOut: string; reason: string }): Regularization {
    const actor = this.guard();
    const data = parse(
      z.object({ date: isoDate, clockIn: time, clockOut: time, reason: z.string().trim().min(5, "Add a short reason").max(300) }),
      input,
    );
    if (data.date > today()) throw validation("You can only regularize past days");
    const overnight = toMinutes(this.ruleFor(actor).shiftEnd) < toMinutes(this.ruleFor(actor).shiftStart);
    if (!overnight && data.clockOut <= data.clockIn) throw validation("Clock-out must be after clock-in");
    if (this.list("regularizations", { userId: actor.id, date: data.date, status: "pending" }).length)
      throw conflict("A request for this date is already pending");
    const req = this.insert("regularizations", {
      ...data,
      userId: actor.id,
      status: "pending",
      approverId: actor.managerId,
      approval: this.approvals.start("regularization"),
    });
    this.notifyMany(this.approvals.approversFor(req), "Attendance regularization", `${actor.name} requested a correction for ${data.date}`, "/app/attendance");
    return req;
  }

  reviewRegularization(id: string, approve: boolean, note?: string): Regularization {
    const actor = this.guard();
    const req = this.get("regularizations", id);
    const { approval, outcome } = this.approvals.decide(actor, req, approve, note);
    if (!outcome) {
      const next = this.patch("regularizations", id, { approval });
      this.notifyMany(this.approvals.approversFor(next), "Attendance regularization", `A correction for ${req.date} needs your approval`, "/app/attendance");
      return next;
    }
    const updated = this.patch("regularizations", id, { approval, status: outcome, reviewedBy: actor.id, reviewNote: note });
    if (outcome === "approved") {
      const requester = this.user(req.userId);
      const derived = deriveAttendanceStatus(this.ruleFor(requester), req.clockIn, req.clockOut);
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

/* ======================================================================== */
/* Leave                                                                    */
/* ======================================================================== */

const optionalPositive = z.number().nullish().transform((v) => (typeof v === "number" && v > 0 ? v : undefined));

const leaveTypeSchema = z.object({
  name: z.string().trim().min(2).max(40),
  code: z.string().trim().min(1).max(6).toUpperCase(),
  annualQuota: z.number().min(0).max(366),
  paid: z.boolean(),
  carryForward: z.boolean(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#6366f1"),
  accrual: z.enum(["upfront", "monthly", "quarterly"]).default("upfront"),
  prorate: z.boolean().default(false),
  carryForwardLimit: optionalPositive,
  maxDaysPerRequest: optionalPositive,
  minNoticeDays: optionalPositive,
  encashable: z.boolean().default(false),
});

export interface LeaveBalance {
  type: LeaveType;
  /** Entitlement so far this year: accrued + carried forward. */
  quota: number;
  accrued: number;
  carriedForward: number;
  used: number;
  pending: number;
  available: number;
}

const halfRound = (n: number) => Math.round(n * 2) / 2;
const COMP_OFF_VALID_DAYS = 90;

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
    if (id && this.get("leaveTypes", id).isCompOff) return this.patch("leaveTypes", id, { name: data.name, color: data.color });
    return id ? this.patch("leaveTypes", id, data) : this.insert("leaveTypes", data);
  }

  /** Types with history are archived, not deleted, so past requests keep their label. */
  removeType(id: string) {
    this.requireHr();
    if (this.get("leaveTypes", id).isCompOff) throw conflict("The comp-off type is managed by the system");
    if (this.list("leaveRequests", { leaveTypeId: id }).length) this.patch("leaveTypes", id, { archived: true });
    else this.destroy("leaveTypes", id);
  }

  /** Holidays for a year: HR sees all; others see company-wide ones and their location's. */
  holidays(year = today().slice(0, 4)): Holiday[] {
    const actor = this.guard();
    return this.list("holidays")
      .filter((h) => h.date.startsWith(year))
      .filter((h) => actor.role === "hr_admin" || !h.locationId || h.locationId === actor.locationId)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  saveHoliday(input: { name: string; date: string; optional: boolean; locationId?: string }, id?: string): Holiday {
    this.requireHr();
    const data = parse(
      z.object({ name: z.string().trim().min(2).max(60), date: isoDate, optional: z.boolean(), locationId: z.string().optional().transform((v) => v || undefined) }),
      input,
    );
    if (data.locationId) this.get("locations", data.locationId);
    const clash = this.list("holidays", { date: data.date }).find((h) => h.id !== id && (h.locationId ?? "") === (data.locationId ?? ""));
    if (clash) throw conflict(`${clash.name} is already on that date`);
    return id ? this.patch("holidays", id, data) : this.insert("holidays", data);
  }
  removeHoliday(id: string) {
    this.requireHr();
    this.destroy("holidays", id);
  }

  private holidaySet(user?: User): Set<string> {
    return new Set(
      this.list("holidays")
        .filter((h) => !h.optional && (!h.locationId || h.locationId === user?.locationId))
        .map((h) => h.date),
    );
  }

  /** Working days in a range for a user (default: caller): skips weekly offs and their holidays. */
  countDays(from: string, to: string, halfDay = false, userId?: string): number {
    const actor = this.ctx.requireActor();
    const user = userId ? this.ctx.repo("users").findById(userId) ?? actor : actor;
    const { workWeek } = this.ctx.company()!.settings;
    const holidays = this.holidaySet(user);
    const days = eachDay(from, to).filter((d) => workWeek.includes(weekday(d)) && !holidays.has(d)).length;
    return halfDay ? Math.min(days, 0.5) : days;
  }

  /** Accrued entitlement for a year (accrual mode + pro-rata for joiners). */
  private accrued(type: LeaveType, user: User, year: string): number {
    const y = Number(year);
    const joined = user.joiningDate ?? `${year}-01-01`;
    const joinYear = Number(joined.slice(0, 4));
    if (joinYear > y) return 0;
    const startMonth = type.prorate && joinYear === y ? Number(joined.slice(5, 7)) - 1 : 0;
    const now = today();
    const nowYear = Number(now.slice(0, 4));
    const monthsElapsed = y < nowYear ? 12 : y > nowYear ? 0 : Number(now.slice(5, 7));
    const quota = type.annualQuota;
    switch (type.accrual ?? "upfront") {
      case "monthly":
        return halfRound((quota / 12) * Math.max(0, monthsElapsed - startMonth));
      case "quarterly": {
        const quartersStarted = [0, 3, 6, 9].filter((m) => m >= Math.ceil(startMonth / 3) * 3 && m < monthsElapsed).length;
        return halfRound((quota / 4) * quartersStarted);
      }
      default:
        return y > nowYear ? 0 : halfRound((quota * (12 - startMonth)) / 12);
    }
  }

  private usage(userId: string, typeId: string, year: string) {
    const mine = this.list("leaveRequests", { userId, leaveTypeId: typeId }).filter((r) => r.from.startsWith(year));
    return {
      used: mine.filter((r) => r.status === "approved").reduce((s, r) => s + r.days, 0),
      pending: mine.filter((r) => r.status === "pending").reduce((s, r) => s + r.days, 0),
    };
  }

  /** Remaining days that roll over from the previous year (bounded by the cap). */
  private carriedForward(type: LeaveType, user: User, year: string, depth = 0): number {
    if (!type.carryForward || type.isCompOff || depth > 4) return 0;
    const prev = String(Number(year) - 1);
    if (Number(prev) < Number((user.joiningDate ?? year).slice(0, 4))) return 0;
    const entitled = this.accrued(type, user, prev) + this.carriedForward(type, user, prev, depth + 1);
    const remaining = Math.max(0, entitled - this.usage(user.id, type.id, prev).used);
    return type.carryForwardLimit !== undefined ? Math.min(remaining, type.carryForwardLimit) : remaining;
  }

  /** Approved comp-off credits that have not lapsed. */
  private compOffCredit(userId: string, year: string): number {
    const t = today();
    return this.list("compOffs", { userId, status: "approved" })
      .filter((c) => c.workedOn.startsWith(year) && c.expiresOn >= t)
      .reduce((s, c) => s + c.days, 0);
  }

  private balanceFor(type: LeaveType, user: User, year: string): LeaveBalance {
    const { used, pending } = this.usage(user.id, type.id, year);
    const accrued = type.isCompOff ? this.compOffCredit(user.id, year) : this.accrued(type, user, year);
    const carriedForward = this.carriedForward(type, user, year);
    const quota = accrued + carriedForward;
    return { type, quota, accrued, carriedForward, used, pending, available: Math.max(0, quota - used - pending) };
  }

  balances(userId = this.guard().id, year = today().slice(0, 4)): LeaveBalance[] {
    const actor = this.guard();
    if (!this.access.canSee(userId, actor)) throw forbidden();
    const user = this.ctx.repo("users").findById(userId);
    if (!user || user.companyId !== this.ctx.companyId()) throw forbidden();
    return this.types().map((type) => this.balanceFor(type, user, year));
  }

  requests(): LeaveRequest[] {
    const actor = this.guard();
    const items = this.visibleOrActionable(this.list("leaveRequests"), actor).sort((a, b) => b.from.localeCompare(a.from));
    return this.approvals.annotate(items, actor);
  }

  /** Approved leave overlapping a date, visible company-wide ("who is away"). */
  onLeave(date = today()): LeaveRequest[] {
    this.guard();
    return this.list("leaveRequests", { status: "approved" }).filter((r) => r.from <= date && r.to >= date);
  }

  /** Approved and pending leave overlapping a month, for the team calendar. */
  calendar(month: string): { userId: string; from: string; to: string; status: string; leaveTypeId: string; halfDay: boolean }[] {
    const actor = this.guard();
    parse(z.string().regex(/^\d{4}-\d{2}$/), month);
    const start = `${month}-01`;
    const end = `${month}-31`;
    const visible = new Set(this.access.visibleUserIds(actor));
    // Managers and HR see their scope; everyone sees approved leave of their department.
    const dept = actor.departmentId;
    const deptIds = new Set(this.access.companyUsers().filter((u) => dept && u.departmentId === dept).map((u) => u.id));
    return this.list("leaveRequests")
      .filter((r) => (r.status === "approved" || r.status === "pending") && r.from <= end && r.to >= start)
      .filter((r) => visible.has(r.userId) || (r.status === "approved" && deptIds.has(r.userId)))
      .map(({ userId, from, to, status, leaveTypeId, halfDay }) => ({ userId, from, to, status, leaveTypeId, halfDay }));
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
    if (type.maxDaysPerRequest && days > type.maxDaysPerRequest) throw validation(`${type.name} allows at most ${type.maxDaysPerRequest} day(s) per request`);
    if (type.minNoticeDays && daysBetween(today(), data.from) < type.minNoticeDays)
      throw validation(`${type.name} must be applied at least ${type.minNoticeDays} day(s) in advance`);
    if (data.from.slice(0, 4) !== data.to.slice(0, 4)) throw validation("Split leave that crosses the new year into two requests");
    const overlap = this.list("leaveRequests", { userId: actor.id }).find(
      (r) => (r.status === "pending" || r.status === "approved") && r.from <= data.to && r.to >= data.from,
    );
    if (overlap) throw conflict(`You already have leave from ${overlap.from} to ${overlap.to}`);
    const balance = this.balanceFor(type, actor, data.from.slice(0, 4));
    if (type.paid && days > balance.available) throw validation(`Only ${balance.available} day(s) of ${type.name} available`);
    const req = this.insert("leaveRequests", {
      ...data,
      userId: actor.id,
      days,
      status: "pending",
      approverId: actor.managerId,
      approval: this.approvals.start("leave"),
    });
    this.notifyMany(this.approvals.approversFor(req), "Leave request", `${actor.name} applied for ${days} day(s) of ${type.name}`, "/app/leave");
    return req;
  }

  review(id: string, approve: boolean, note?: string): LeaveRequest {
    const actor = this.guard();
    const req = this.get("leaveRequests", id);
    const { approval, outcome } = this.approvals.decide(actor, req, approve, note);
    if (!outcome) {
      const next = this.patch("leaveRequests", id, { approval });
      this.notifyMany(this.approvals.approversFor(next), "Leave request", `A leave request (${req.days} day(s) from ${req.from}) needs your approval`, "/app/leave");
      return next;
    }
    const updated = this.patch("leaveRequests", id, { approval, status: outcome, reviewedBy: actor.id, reviewNote: note });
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

  /* Comp-off -------------------------------------------------------------- */

  /** The system leave type comp-off credits go to (created on first use). */
  private compOffType(): LeaveType {
    const existing = this.list("leaveTypes").find((t) => t.isCompOff);
    if (existing) return existing.archived ? this.patch("leaveTypes", existing.id, { archived: false }) : existing;
    const code = this.list("leaveTypes").some((t) => t.code === "CO") ? "COF" : "CO";
    return this.insert("leaveTypes", { name: "Comp Off", code, annualQuota: 0, paid: true, carryForward: false, color: "#f59e0b", isCompOff: true });
  }

  compOffs(): CompOff[] {
    const actor = this.guard();
    const items = this.visibleOrActionable(this.list("compOffs"), actor).sort((a, b) => b.workedOn.localeCompare(a.workedOn));
    return this.approvals.annotate(items, actor);
  }

  /** Claim credit for working on a weekly off or holiday. */
  requestCompOff(input: { workedOn: string; halfDay?: boolean; reason: string }): CompOff {
    const actor = this.guard();
    const data = parse(z.object({ workedOn: isoDate, halfDay: z.boolean().default(false), reason: z.string().trim().min(5, "Add what you worked on").max(300) }), input);
    const t = today();
    if (data.workedOn > t) throw validation("You can only claim days you have already worked");
    if (daysBetween(data.workedOn, t) > 30) throw validation("Claim comp-off within 30 days of the day worked");
    const { workWeek } = this.ctx.company()!.settings;
    if (workWeek.includes(weekday(data.workedOn)) && !this.holidaySet(actor).has(data.workedOn))
      throw validation("Comp-off is only for weekly offs and holidays");
    if (this.ctx.effectiveModules().includes("attendance")) {
      const rec = this.list("attendance", { userId: actor.id, date: data.workedOn })[0];
      if (!rec?.clockIn) throw validation("There is no attendance for that day. Regularize it first.");
    }
    if (this.list("compOffs", { userId: actor.id, workedOn: data.workedOn }).some((c) => c.status === "pending" || c.status === "approved"))
      throw conflict("You already claimed that day");
    this.compOffType();
    const claim = this.insert("compOffs", {
      userId: actor.id,
      workedOn: data.workedOn,
      days: data.halfDay ? 0.5 : 1,
      reason: data.reason,
      status: "pending",
      expiresOn: shiftDays(data.workedOn, COMP_OFF_VALID_DAYS),
      approval: this.approvals.start("leave"),
    });
    this.notifyMany(this.approvals.approversFor(claim), "Comp-off request", `${actor.name} worked on ${data.workedOn} and claimed comp-off`, "/app/leave");
    return claim;
  }

  reviewCompOff(id: string, approve: boolean, note?: string): CompOff {
    const actor = this.guard();
    const claim = this.get("compOffs", id);
    const { approval, outcome } = this.approvals.decide(actor, claim, approve, note);
    if (!outcome) {
      const next = this.patch("compOffs", id, { approval });
      this.notifyMany(this.approvals.approversFor(next), "Comp-off request", `A comp-off for ${claim.workedOn} needs your approval`, "/app/leave");
      return next;
    }
    const updated = this.patch("compOffs", id, { approval, status: outcome, reviewedBy: actor.id });
    this.notify(claim.userId, `Comp-off ${outcome}`, `Your comp-off for ${claim.workedOn} was ${outcome}${outcome === "approved" ? ` (use by ${claim.expiresOn})` : ""}`, "/app/leave");
    return updated;
  }
}

/* ======================================================================== */
/* Timesheets                                                               */
/* ======================================================================== */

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
