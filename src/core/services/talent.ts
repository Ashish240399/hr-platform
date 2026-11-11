import { z } from "zod";
import { conflict, forbidden, limitError, validation } from "../domain/errors";
import type {
  Candidate,
  CandidateStage,
  ChecklistKind,
  ChecklistTask,
  Goal,
  JobOpening,
  PerformanceReview,
  Praise,
  ReviewCycle,
  Separation,
  User,
} from "../domain/types";
import { shiftDays, today } from "../infrastructure/dates";
import { generateTempPassword } from "./auth";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date");
const rating = z.number().int().min(1, "Rate 1 to 5").max(5, "Rate 1 to 5");

const goalSchema = z.object({
  userId: z.string().optional(),
  title: z.string().trim().min(3, "Add a title").max(100),
  description: z.string().trim().max(400).default(""),
  dueDate: isoDate,
  weight: z.number().min(0).max(100).default(1),
});

function goalStatus(progress: number, dueDate: string): Goal["status"] {
  if (progress >= 100) return "completed";
  if (dueDate < today()) return "behind";
  return progress < 30 && dueDate < shiftDays(today(), 21) ? "at_risk" : "on_track";
}

export class PerformanceService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "performance");
  }

  goals(): Goal[] {
    const actor = this.guard();
    return this.access.scope(this.list("goals"), actor).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }

  saveGoal(input: z.input<typeof goalSchema>, id?: string): Goal {
    const actor = this.guard();
    const data = parse(goalSchema, input);
    const userId = id ? this.get("goals", id).userId : data.userId || actor.id;
    if (userId !== actor.id && !this.access.canApproveFor(userId, actor)) throw forbidden();
    const { userId: _u, ...rest } = data;
    void _u;
    if (id) {
      const current = this.get("goals", id);
      return this.patch("goals", id, { ...rest, status: goalStatus(current.progress, rest.dueDate) });
    }
    const goal = this.insert("goals", { ...rest, userId, progress: 0, status: goalStatus(0, rest.dueDate) });
    if (userId !== actor.id) this.notify(userId, "New goal", `${actor.name} set a goal: ${goal.title}`, "/app/performance");
    return goal;
  }

  setProgress(id: string, progress: number): Goal {
    const actor = this.guard();
    const goal = this.get("goals", id);
    if (goal.userId !== actor.id && !this.access.canApproveFor(goal.userId, actor)) throw forbidden();
    const p = Math.max(0, Math.min(100, Math.round(progress)));
    return this.patch("goals", id, { progress: p, status: goalStatus(p, goal.dueDate) });
  }

  removeGoal(id: string) {
    const actor = this.guard();
    const goal = this.get("goals", id);
    if (goal.userId !== actor.id && !this.access.canApproveFor(goal.userId, actor)) throw forbidden();
    this.destroy("goals", id);
  }

  cycles(): ReviewCycle[] {
    const actor = this.guard();
    const all = this.list("reviewCycles").sort((a, b) => b.periodStart.localeCompare(a.periodStart));
    return actor.role === "hr_admin" ? all : all.filter((c) => c.status !== "draft");
  }

  createCycle(input: { name: string; periodStart: string; periodEnd: string }): ReviewCycle {
    this.requireHr();
    const data = parse(z.object({ name: z.string().trim().min(3).max(60), periodStart: isoDate, periodEnd: isoDate }), input);
    if (data.periodEnd <= data.periodStart) throw validation("The period must end after it starts");
    return this.insert("reviewCycles", { ...data, status: "draft" });
  }

  /** Opens the cycle: one review per active employee, reviewed by their manager. */
  startCycle(id: string): ReviewCycle {
    this.requireHr();
    const cycle = this.get("reviewCycles", id);
    if (cycle.status !== "draft") throw conflict("This cycle has already started");
    const people = this.access.companyUsers().filter((u) => u.status === "active" || u.status === "invited");
    this.ctx.repo("reviews").createMany(
      people.map((u) => ({
        companyId: this.ctx.companyId(), cycleId: id, userId: u.id, reviewerId: u.managerId, status: "pending_self" as const,
      })),
    );
    this.ctx.emit("reviews", "create");
    for (const u of people) this.notify(u.id, "Review cycle started", `${cycle.name}: please complete your self review`, "/app/performance");
    return this.patch("reviewCycles", id, { status: "active" });
  }

  closeCycle(id: string): ReviewCycle {
    this.requireHr();
    const cycle = this.get("reviewCycles", id);
    if (cycle.status !== "active") throw conflict("Only an active cycle can be closed");
    return this.patch("reviewCycles", id, { status: "closed" });
  }

  /** Publish and lock: ratings become visible to employees and can no longer change. */
  publishCycle(id: string): ReviewCycle {
    this.requireHr();
    const cycle = this.get("reviewCycles", id);
    if (cycle.status !== "closed") throw conflict("Close the cycle before publishing results");
    for (const r of this.list("reviews", { cycleId: id })) {
      if (r.status === "completed") {
        this.patch("reviews", r.id, { status: "published" });
        this.notify(r.userId, "Review published", `Your ${cycle.name} review is available`, "/app/performance");
      }
    }
    this.audit("performance.publish", "reviewCycles", `Published ${cycle.name}`, id);
    return this.patch("reviewCycles", id, { status: "published" });
  }

  removeCycle(id: string) {
    this.requireHr();
    const cycle = this.get("reviewCycles", id);
    if (cycle.status !== "draft") throw conflict("Only a draft cycle can be deleted");
    this.destroy("reviewCycles", id);
  }

  /** Reviews the caller may see. Manager ratings stay hidden from the reviewee until published. */
  reviews(cycleId?: string): PerformanceReview[] {
    const actor = this.guard();
    return this.access
      .scope(this.list("reviews", cycleId ? { cycleId } : {}), actor)
      .map((r) =>
        r.userId === actor.id && r.status !== "published"
          ? { ...r, managerRating: undefined, managerComment: undefined, finalRating: undefined }
          : r,
      );
  }

  private activeReview(id: string): PerformanceReview {
    const review = this.get("reviews", id);
    if (this.get("reviewCycles", review.cycleId).status !== "active") throw conflict("This review cycle is not open");
    return review;
  }

  submitSelf(id: string, input: { rating: number; comment: string }): PerformanceReview {
    const actor = this.guard();
    const review = this.activeReview(id);
    if (review.userId !== actor.id) throw forbidden();
    if (review.status !== "pending_self") throw conflict("Your self review is already submitted");
    const data = parse(z.object({ rating, comment: z.string().trim().min(10, "Write a few sentences").max(2000) }), input);
    const updated = this.patch("reviews", id, { selfRating: data.rating, selfComment: data.comment, status: "pending_manager" });
    if (review.reviewerId) this.notify(review.reviewerId, "Review ready", `${actor.name} submitted their self review`, "/app/performance");
    return updated;
  }

  submitManager(id: string, input: { rating: number; comment: string }): PerformanceReview {
    const actor = this.guard();
    const review = this.activeReview(id);
    if (review.userId === actor.id || !this.access.canApproveFor(review.userId, actor)) throw forbidden();
    if (review.status !== "pending_manager") throw conflict(review.status === "pending_self" ? "Waiting for the self review" : "This review is already complete");
    const data = parse(z.object({ rating, comment: z.string().trim().min(10, "Write a few sentences").max(2000) }), input);
    return this.patch("reviews", id, {
      managerRating: data.rating, managerComment: data.comment, finalRating: data.rating, reviewerId: actor.id, status: "completed",
    });
  }
}

export class RecognitionService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "recognition");
  }

  wall(): Praise[] {
    this.guard();
    return this.list("praise").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  give(input: { toId: string; badge: Praise["badge"]; message: string }): Praise {
    const actor = this.guard();
    const data = parse(
      z.object({
        toId: z.string().min(1, "Pick a colleague"),
        badge: z.enum(["team_player", "innovator", "customer_hero", "leader", "go_getter"]),
        message: z.string().trim().min(5, "Say a little more").max(400),
      }),
      input,
    );
    if (data.toId === actor.id) throw validation("You cannot praise yourself");
    const to = this.ctx.repo("users").findById(data.toId);
    if (!to || to.companyId !== this.ctx.companyId()) throw validation("Colleague not found");
    const praise = this.insert("praise", { ...data, fromId: actor.id, likes: [] });
    this.notify(data.toId, "You received praise", `${actor.name}: ${data.message.slice(0, 80)}`, "/app/recognition");
    return praise;
  }

  toggleLike(id: string): Praise {
    const actor = this.guard();
    const p = this.get("praise", id);
    const likes = p.likes.includes(actor.id) ? p.likes.filter((l) => l !== actor.id) : [...p.likes, actor.id];
    return this.patch("praise", id, { likes });
  }

  remove(id: string) {
    const actor = this.guard();
    const p = this.get("praise", id);
    if (p.fromId !== actor.id && actor.role !== "hr_admin") throw forbidden();
    this.destroy("praise", id);
  }

  leaderboard(): { userId: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const p of this.wall()) counts.set(p.toId, (counts.get(p.toId) ?? 0) + 1);
    return [...counts.entries()].map(([userId, count]) => ({ userId, count })).sort((a, b) => b.count - a.count).slice(0, 5);
  }
}

const jobSchema = z.object({
  title: z.string().trim().min(3).max(80),
  departmentId: z.string().optional().transform((v) => v || undefined),
  locationId: z.string().optional().transform((v) => v || undefined),
  hiringManagerId: z.string().optional().transform((v) => v || undefined),
  employmentType: z.enum(["full_time", "part_time", "contract", "intern"]).default("full_time"),
  openings: z.number().int().min(1).max(500).default(1),
  status: z.enum(["open", "on_hold", "closed"]).default("open"),
  description: z.string().trim().max(2000).default(""),
});
const candidateSchema = z.object({
  jobId: z.string().min(1, "Pick a job"),
  name: z.string().trim().min(2).max(80),
  email: z.email("Enter a valid email"),
  phone: z.string().trim().max(20).optional(),
  source: z.enum(["careers_page", "referral", "linkedin", "agency", "other"]).default("other"),
  expectedCtc: z.number().min(0).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const CANDIDATE_STAGES: CandidateStage[] = ["applied", "screening", "interview", "offer", "hired", "rejected"];

export class RecruitmentService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "recruitment");
  }

  private isRecruiter(actor: User) {
    return actor.role === "hr_admin" || actor.role === "recruiter";
  }
  private requireRecruiter() {
    const a = this.guard();
    if (!this.isRecruiter(a)) throw forbidden("Recruiters only");
    return a;
  }
  canManage() {
    const a = this.ctx.actor();
    return !!a && this.isRecruiter(a);
  }

  /** Recruiters see every opening; hiring managers only their own. */
  jobs(): JobOpening[] {
    const actor = this.guard();
    const all = this.list("jobs").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return this.isRecruiter(actor) ? all : all.filter((j) => j.hiringManagerId === actor.id);
  }

  saveJob(input: z.input<typeof jobSchema>, id?: string): JobOpening {
    this.requireRecruiter();
    const data = parse(jobSchema, input);
    return id ? this.patch("jobs", id, data) : this.insert("jobs", data);
  }

  removeJob(id: string) {
    this.requireRecruiter();
    if (this.list("candidates", { jobId: id }).length) throw conflict("This opening has candidates. Close it instead.");
    this.destroy("jobs", id);
  }

  candidates(jobId?: string): Candidate[] {
    this.guard();
    const jobIds = new Set(this.jobs().map((j) => j.id));
    return this.list("candidates", jobId ? { jobId } : {})
      .filter((c) => jobIds.has(c.jobId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  addCandidate(input: z.input<typeof candidateSchema>): Candidate {
    this.requireRecruiter();
    const data = parse(candidateSchema, input);
    const job = this.get("jobs", data.jobId);
    if (job.status !== "open") throw validation("This opening is not accepting candidates");
    const email = data.email.toLowerCase();
    if (this.list("candidates", { jobId: job.id }).some((c) => c.email === email)) throw conflict("This candidate already applied to this opening");
    return this.insert("candidates", { ...data, email, stage: "applied" });
  }

  /** Hiring managers may rate and annotate; only recruiters move stages. */
  updateCandidate(id: string, patch: { rating?: number; notes?: string }): Candidate {
    this.guard();
    const c = this.get("candidates", id);
    if (!this.jobs().some((j) => j.id === c.jobId)) throw forbidden();
    const data = parse(z.object({ rating: rating.optional(), notes: z.string().trim().max(1000).optional() }), patch);
    return this.patch("candidates", id, data);
  }

  moveCandidate(id: string, stage: CandidateStage): Candidate {
    this.requireRecruiter();
    const c = this.get("candidates", id);
    if (c.stage === "hired") throw conflict("This candidate has already been hired");
    if (stage === "hired") throw validation("Use “Hire” to convert the candidate into an employee");
    if (!CANDIDATE_STAGES.includes(stage)) throw validation("Unknown stage");
    return this.patch("candidates", id, { stage });
  }

  /** Converts an offered candidate into an employee account. */
  hire(id: string, input: { joiningDate: string; annualCtc?: number }): { candidate: Candidate; temporaryPassword: string } {
    this.requireRecruiter();
    const c = this.get("candidates", id);
    if (c.stage !== "offer") throw validation("Move the candidate to Offer before hiring");
    parse(isoDate, input.joiningDate);
    const job = this.get("jobs", c.jobId);
    const users = this.access.companyUsers();
    const used = users.filter((u) => u.status !== "exited" && u.status !== "disabled").length;
    const limit = this.ctx.plan()?.seatLimit ?? 0;
    if (used >= limit) throw limitError(`Seat limit reached (${limit}). Ask your provider to upgrade the plan.`);
    if (this.ctx.repo("users").findOne({ email: c.email })) throw conflict("An account with this email already exists");
    const max = users.map((u) => Number(u.employeeCode?.replace(/\D/g, "") ?? 0)).reduce((a, b) => Math.max(a, b), 0);
    const temporaryPassword = generateTempPassword();
    const user = this.ctx.repo("users").create({
      companyId: this.ctx.companyId(),
      name: c.name,
      email: c.email,
      phone: c.phone,
      password: temporaryPassword,
      role: "employee",
      status: "invited",
      mustChangePassword: true,
      employeeCode: `EMP${String(max + 1).padStart(3, "0")}`,
      departmentId: job.departmentId,
      locationId: job.locationId,
      managerId: job.hiringManagerId,
      employmentType: job.employmentType,
      joiningDate: input.joiningDate,
      annualCtc: input.annualCtc ?? c.expectedCtc,
    });
    this.ctx.emit("users", "create", user.id);
    this.audit("recruitment.hire", "candidates", `Hired ${c.name} for ${job.title}`, id);
    const candidate = this.patch("candidates", id, { stage: "hired", hiredUserId: user.id });
    const hiredCount = this.list("candidates", { jobId: job.id, stage: "hired" }).length;
    if (hiredCount >= job.openings) this.patch("jobs", job.id, { status: "closed" });
    return { candidate, temporaryPassword };
  }
}

const DEFAULT_TASKS: Record<ChecklistKind, { title: string; owner: ChecklistTask["owner"]; offset: number }[]> = {
  onboarding: [
    { title: "Collect ID proof, PAN and bank details", owner: "hr", offset: 0 },
    { title: "Issue offer and appointment letters", owner: "hr", offset: 1 },
    { title: "Set up laptop and accounts", owner: "it", offset: 1 },
    { title: "Add to payroll", owner: "finance", offset: 3 },
    { title: "Introduce the team and assign a buddy", owner: "manager", offset: 2 },
    { title: "Read and acknowledge company policies", owner: "employee", offset: 5 },
    { title: "Set 30-60-90 day goals", owner: "manager", offset: 7 },
  ],
  offboarding: [
    { title: "Knowledge transfer and handover", owner: "manager", offset: -5 },
    { title: "Return laptop and other assets", owner: "employee", offset: -1 },
    { title: "Revoke system access", owner: "it", offset: 0 },
    { title: "Full and final settlement", owner: "finance", offset: 0 },
    { title: "Exit interview and relieving letter", owner: "hr", offset: 0 },
  ],
};

export class LifecycleService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "onboarding");
  }

  tasks(kind?: ChecklistKind): ChecklistTask[] {
    const actor = this.guard();
    const all = this.list("checklists", kind ? { kind } : {});
    const scoped = actor.role === "finance" ? all.filter((t) => t.owner === "finance" || t.userId === actor.id) : this.access.scope(all, actor);
    return scoped.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  }

  /** Creates the default checklist for an employee. */
  start(userId: string, kind: ChecklistKind, anchorDate = today()): ChecklistTask[] {
    this.requireHr();
    const user = this.ctx.repo("users").findById(userId);
    if (!user || user.companyId !== this.ctx.companyId()) throw validation("Employee not found");
    if (this.list("checklists", { userId, kind }).length) throw conflict(`An ${kind} checklist already exists for ${user.name}`);
    const created = this.ctx.repo("checklists").createMany(
      DEFAULT_TASKS[kind].map((t) => ({
        companyId: this.ctx.companyId(), userId, kind, title: t.title, owner: t.owner, dueDate: shiftDays(anchorDate, t.offset), done: false,
      })),
    );
    this.ctx.emit("checklists", "create");
    this.notify(userId, kind === "onboarding" ? "Welcome aboard" : "Exit checklist", "You have checklist items to complete", "/app/onboarding");
    return created;
  }

  addTask(input: { userId: string; kind: ChecklistKind; title: string; owner: ChecklistTask["owner"]; dueDate?: string }): ChecklistTask {
    this.requireHr();
    const data = parse(
      z.object({
        userId: z.string().min(1),
        kind: z.enum(["onboarding", "offboarding"]),
        title: z.string().trim().min(3).max(120),
        owner: z.enum(["hr", "manager", "it", "employee", "finance"]),
        dueDate: isoDate.optional(),
      }),
      input,
    );
    return this.insert("checklists", { ...data, done: false });
  }

  private canComplete(task: ChecklistTask, actor: User): boolean {
    if (actor.role === "hr_admin") return true;
    if (task.owner === "employee") return task.userId === actor.id;
    if (task.owner === "manager") return this.access.reportIds(actor.id).includes(task.userId);
    if (task.owner === "finance") return actor.role === "finance";
    return false;
  }

  canToggle(task: ChecklistTask): boolean {
    const a = this.ctx.actor();
    return !!a && this.canComplete(task, a);
  }

  /** Ids of the visible tasks the caller may tick off (one call instead of one per task). */
  toggleableIds(kind?: ChecklistKind): string[] {
    const actor = this.guard();
    return this.tasks(kind).filter((t) => this.canComplete(t, actor)).map((t) => t.id);
  }

  toggle(id: string): ChecklistTask {
    const actor = this.guard();
    const task = this.get("checklists", id);
    if (!this.canComplete(task, actor)) throw forbidden(`This task belongs to ${task.owner}`);
    return this.patch("checklists", id, { done: !task.done, doneBy: task.done ? undefined : actor.id });
  }

  removeTask(id: string) {
    this.requireHr();
    this.destroy("checklists", id);
  }

  separations(): Separation[] {
    const actor = this.guard();
    return this.access.scope(this.list("separations"), actor).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  resign(input: { lastWorkingDay: string; reason: string }): Separation {
    const actor = this.guard();
    const data = parse(z.object({ lastWorkingDay: isoDate, reason: z.string().trim().min(5, "Add a reason").max(600) }), input);
    if (data.lastWorkingDay <= today()) throw validation("Last working day must be in the future");
    if (this.list("separations", { userId: actor.id }).some((s) => s.status === "pending" || s.status === "approved"))
      throw conflict("You already have an open resignation");
    const sep = this.insert("separations", { ...data, userId: actor.id, type: "resignation", noticeDate: today(), status: "pending" });
    if (actor.managerId) this.notify(actor.managerId, "Resignation submitted", `${actor.name} has resigned`, "/app/onboarding");
    for (const hr of this.access.companyUsers().filter((u) => u.role === "hr_admin"))
      this.notify(hr.id, "Resignation submitted", `${actor.name} has resigned`, "/app/onboarding");
    return sep;
  }

  withdraw(id: string): Separation {
    const actor = this.guard();
    const sep = this.get("separations", id);
    if (sep.userId !== actor.id) throw forbidden();
    if (sep.status !== "pending") throw conflict("Only a pending resignation can be withdrawn");
    return this.patch("separations", id, { status: "withdrawn" });
  }

  /** Approving puts the employee on notice and creates the exit checklist. */
  review(id: string, approve: boolean): Separation {
    const actor = this.requireHr();
    const sep = this.get("separations", id);
    if (sep.status !== "pending") throw conflict("This resignation was already reviewed");
    const updated = this.patch("separations", id, { status: approve ? "approved" : "rejected", reviewedBy: actor.id });
    if (approve) {
      this.ctx.repo("users").update(sep.userId, { status: "on_notice" });
      this.ctx.emit("users", "update", sep.userId);
      if (!this.list("checklists", { userId: sep.userId, kind: "offboarding" }).length) this.start(sep.userId, "offboarding", sep.lastWorkingDay);
    }
    this.notify(sep.userId, `Resignation ${updated.status}`, `Your resignation was ${updated.status}`, "/app/onboarding");
    this.audit("separation.review", "separations", `${updated.status} resignation`, id);
    return updated;
  }

  /** Final step: the account is deactivated and the seat is freed. */
  complete(id: string): Separation {
    this.requireHr();
    const sep = this.get("separations", id);
    if (sep.status !== "approved") throw conflict("Approve the resignation first");
    const open = this.list("checklists", { userId: sep.userId, kind: "offboarding", done: false }).length;
    if (open) throw validation(`${open} exit task(s) are still open`);
    if (this.list("assets", { assignedTo: sep.userId }).length) throw validation("Company assets are still assigned to this employee");
    this.ctx.repo("users").update(sep.userId, { status: "exited" });
    this.ctx.emit("users", "update", sep.userId);
    this.audit("separation.complete", "separations", "Exit completed; account deactivated", id);
    return this.patch("separations", id, { status: "completed" });
  }
}
