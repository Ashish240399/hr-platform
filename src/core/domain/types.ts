/**
 * Persistence-agnostic domain model.
 *
 * Every record has `id`, `createdAt`, `updatedAt`. Tenant-owned records also
 * carry `companyId` (row-level multi-tenancy). Collections map 1:1 to tables /
 * MongoDB collections when moving to a real database.
 */

export type ID = string;
export type ISODate = string; // yyyy-MM-dd
export type ISODateTime = string;

export interface BaseEntity {
  id: ID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

export interface TenantEntity extends BaseEntity {
  companyId: ID;
}

/* ------------------------------------------------------------------ */
/* Platform                                                            */
/* ------------------------------------------------------------------ */

export type Role = "super_admin" | "hr_admin" | "manager" | "employee" | "finance" | "recruiter";
export const TENANT_ROLES: Exclude<Role, "super_admin">[] = [
  "hr_admin",
  "manager",
  "finance",
  "recruiter",
  "employee",
];

export type ModuleId =
  | "dashboard"
  | "employees"
  | "organization"
  | "attendance"
  | "leave"
  | "announcements"
  | "documents"
  | "payroll"
  | "expenses"
  | "helpdesk"
  | "onboarding"
  | "performance"
  | "recognition"
  | "assets"
  | "recruitment"
  | "timesheets"
  | "analytics"
  | "audit";

export type PlanId = string; // "starter" | "growth" | "enterprise" | custom

export interface Plan extends BaseEntity {
  name: string;
  description: string;
  /** Price per active employee per month, in INR. */
  pricePerEmployee: number;
  seatLimit: number;
  modules: ModuleId[];
  sortOrder: number;
  highlighted?: boolean;
  archived?: boolean;
}

export type CompanyStatus = "active" | "trial" | "suspended";
export type CompanyTemplateId = "startup" | "services" | "manufacturing" | "enterprise" | "custom";

export interface CompanySettings {
  workWeek: number[]; // 0 = Sunday … 6 = Saturday
  shiftStart: string; // HH:mm
  shiftEnd: string; // HH:mm
  graceMinutes: number;
  currency: string;
  timezone: string;
  payrollDay: number; // day of month salaries are paid
}

export interface Company extends BaseEntity {
  name: string;
  slug: string;
  industry: string;
  template: CompanyTemplateId;
  planId: PlanId;
  status: CompanyStatus;
  /** Modules switched on, limited to what the plan includes. */
  enabledModules: ModuleId[];
  /** Modules granted by the platform owner outside the plan. */
  addOnModules: ModuleId[];
  contactEmail: string;
  country: string;
  trialEndsAt?: ISODate;
  settings: CompanySettings;
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

export type UserStatus = "active" | "invited" | "on_notice" | "exited" | "disabled";
export type EmploymentType = "full_time" | "part_time" | "contract" | "intern";
export type Gender = "male" | "female" | "other" | "undisclosed";

export interface User extends BaseEntity {
  companyId?: ID; // undefined only for super_admin
  name: string;
  email: string;
  /** Demo-only. Phase 2 moves auth to the server with hashed passwords. */
  password: string;
  role: Role;
  status: UserStatus;
  mustChangePassword?: boolean;
  // Employment profile
  employeeCode?: string;
  departmentId?: ID;
  designationId?: ID;
  locationId?: ID;
  managerId?: ID;
  joiningDate?: ISODate;
  employmentType?: EmploymentType;
  phone?: string;
  dateOfBirth?: ISODate;
  gender?: Gender;
  /** Annual cost-to-company in company currency. Sensitive. */
  annualCtc?: number;
  bankAccount?: string; // sensitive, masked in UI for non-HR
  pan?: string; // sensitive
  emergencyContact?: string;
  probationEndsAt?: ISODate;
}

export interface Department extends TenantEntity {
  name: string;
  code: string;
  headId?: ID;
  costCenter?: string;
  parentId?: ID;
}

export interface Designation extends TenantEntity {
  name: string;
  level: number;
}

export interface Location extends TenantEntity {
  name: string;
  city: string;
  country: string;
}

/* ------------------------------------------------------------------ */
/* Time                                                                */
/* ------------------------------------------------------------------ */

export type AttendanceStatus = "present" | "late" | "half_day" | "absent" | "wfh";

export interface AttendanceRecord extends TenantEntity {
  userId: ID;
  date: ISODate; // unique per user
  clockIn?: string; // HH:mm
  clockOut?: string; // HH:mm
  status: AttendanceStatus;
  workMinutes: number;
  source: "web" | "regularized" | "admin";
  note?: string;
}

export type ApprovalStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface Regularization extends TenantEntity {
  userId: ID;
  date: ISODate;
  clockIn: string;
  clockOut: string;
  reason: string;
  status: ApprovalStatus;
  approverId?: ID;
  reviewedBy?: ID;
  reviewNote?: string;
}

export interface LeaveType extends TenantEntity {
  name: string;
  code: string;
  annualQuota: number;
  paid: boolean;
  carryForward: boolean;
  color: string;
  archived?: boolean;
}

export interface LeaveRequest extends TenantEntity {
  userId: ID;
  leaveTypeId: ID;
  from: ISODate;
  to: ISODate;
  halfDay: boolean;
  days: number;
  reason: string;
  status: ApprovalStatus;
  approverId?: ID;
  reviewedBy?: ID;
  reviewNote?: string;
}

export interface Holiday extends TenantEntity {
  name: string;
  date: ISODate;
  optional: boolean;
}

export interface Project extends TenantEntity {
  name: string;
  code: string;
  client: string;
  status: "active" | "on_hold" | "completed";
  memberIds: ID[];
  billable: boolean;
}

export interface TimesheetEntry extends TenantEntity {
  userId: ID;
  projectId: ID;
  date: ISODate;
  hours: number;
  note: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  reviewedBy?: ID;
}

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

export type PayrollStatus = "draft" | "processed" | "locked" | "paid";

export interface PayrollRun extends TenantEntity {
  month: string; // yyyy-MM
  status: PayrollStatus;
  employeeCount: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  processedBy?: ID;
  lockedBy?: ID;
  lockedAt?: ISODateTime;
  paidAt?: ISODateTime;
}

export interface PayslipLine {
  label: string;
  amount: number;
}

export interface Payslip extends TenantEntity {
  runId: ID;
  userId: ID;
  month: string;
  payableDays: number;
  lopDays: number;
  earnings: PayslipLine[];
  deductions: PayslipLine[];
  gross: number;
  totalDeductions: number;
  net: number;
}

export type ExpenseCategory = "travel" | "meals" | "internet" | "equipment" | "training" | "other";

export interface ExpenseClaim extends TenantEntity {
  userId: ID;
  title: string;
  category: ExpenseCategory;
  amount: number;
  date: ISODate;
  description: string;
  status: "submitted" | "approved" | "rejected" | "reimbursed";
  approverId?: ID;
  reviewedBy?: ID;
  reviewNote?: string;
  reimbursedAt?: ISODateTime;
}

/* ------------------------------------------------------------------ */
/* Talent                                                              */
/* ------------------------------------------------------------------ */

export interface Goal extends TenantEntity {
  userId: ID;
  title: string;
  description: string;
  dueDate: ISODate;
  progress: number; // 0-100
  weight: number;
  status: "on_track" | "at_risk" | "behind" | "completed";
  cycleId?: ID;
}

export interface ReviewCycle extends TenantEntity {
  name: string;
  periodStart: ISODate;
  periodEnd: ISODate;
  status: "draft" | "active" | "closed" | "published";
}

export interface PerformanceReview extends TenantEntity {
  cycleId: ID;
  userId: ID;
  reviewerId?: ID;
  selfRating?: number;
  selfComment?: string;
  managerRating?: number;
  managerComment?: string;
  finalRating?: number;
  status: "pending_self" | "pending_manager" | "completed" | "published";
}

export interface Praise extends TenantEntity {
  fromId: ID;
  toId: ID;
  badge: "team_player" | "innovator" | "customer_hero" | "leader" | "go_getter";
  message: string;
  likes: ID[];
}

export interface JobOpening extends TenantEntity {
  title: string;
  departmentId?: ID;
  locationId?: ID;
  employmentType: EmploymentType;
  openings: number;
  status: "open" | "on_hold" | "closed";
  description: string;
  hiringManagerId?: ID;
}

export type CandidateStage = "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";

export interface Candidate extends TenantEntity {
  jobId: ID;
  name: string;
  email: string;
  phone?: string;
  source: "careers_page" | "referral" | "linkedin" | "agency" | "other";
  stage: CandidateStage;
  rating?: number;
  notes?: string;
  expectedCtc?: number;
  hiredUserId?: ID;
}

export type ChecklistKind = "onboarding" | "offboarding";

export interface ChecklistTask extends TenantEntity {
  userId: ID; // employee the task is about
  kind: ChecklistKind;
  title: string;
  owner: "hr" | "manager" | "it" | "employee" | "finance";
  dueDate?: ISODate;
  done: boolean;
  doneBy?: ID;
}

export interface Separation extends TenantEntity {
  userId: ID;
  type: "resignation" | "termination" | "retirement";
  noticeDate: ISODate;
  lastWorkingDay: ISODate;
  reason: string;
  status: "pending" | "approved" | "rejected" | "completed" | "withdrawn";
  reviewedBy?: ID;
}

/* ------------------------------------------------------------------ */
/* Workplace                                                           */
/* ------------------------------------------------------------------ */

export interface Asset extends TenantEntity {
  name: string;
  type: "laptop" | "monitor" | "phone" | "id_card" | "furniture" | "other";
  serialNo: string;
  value: number;
  status: "available" | "assigned" | "repair" | "retired";
  assignedTo?: ID;
  assignedAt?: ISODate;
}

export interface Announcement extends TenantEntity {
  title: string;
  body: string;
  audience: "all" | "department";
  departmentId?: ID;
  pinned: boolean;
  authorId: ID;
  requiresAck: boolean;
  acknowledgedBy: ID[];
}

export interface CompanyDocument extends TenantEntity {
  title: string;
  category: "policy" | "handbook" | "letter" | "form" | "other";
  body: string;
  /** undefined = visible to the whole company, otherwise one employee's document */
  userId?: ID;
  requiresAck: boolean;
  acknowledgedBy: ID[];
  uploadedBy: ID;
}

export interface TicketComment {
  authorId: ID;
  body: string;
  at: ISODateTime;
}

export interface Ticket extends TenantEntity {
  raisedBy: ID;
  category: "it" | "hr" | "payroll" | "facilities" | "other";
  subject: string;
  description: string;
  priority: "low" | "medium" | "high" | "urgent";
  status: "open" | "in_progress" | "resolved" | "closed";
  assigneeId?: ID;
  comments: TicketComment[];
}

export interface Notification extends TenantEntity {
  userId: ID;
  title: string;
  body: string;
  link?: string;
  read: boolean;
}

export interface AuditEntry extends TenantEntity {
  actorId: ID;
  action: string;
  entity: string;
  entityId?: ID;
  details: string;
}

/** Name → entity type for every collection. */
export interface Collections {
  plans: Plan;
  companies: Company;
  users: User;
  departments: Department;
  designations: Designation;
  locations: Location;
  attendance: AttendanceRecord;
  regularizations: Regularization;
  leaveTypes: LeaveType;
  leaveRequests: LeaveRequest;
  holidays: Holiday;
  projects: Project;
  timesheets: TimesheetEntry;
  payrollRuns: PayrollRun;
  payslips: Payslip;
  expenses: ExpenseClaim;
  goals: Goal;
  reviewCycles: ReviewCycle;
  reviews: PerformanceReview;
  praise: Praise;
  jobs: JobOpening;
  candidates: Candidate;
  checklists: ChecklistTask;
  separations: Separation;
  assets: Asset;
  announcements: Announcement;
  documents: CompanyDocument;
  tickets: Ticket;
  notifications: Notification;
  audit: AuditEntry;
}

export type CollectionName = keyof Collections;

/** Collections that are not tenant-scoped. */
export const GLOBAL_COLLECTIONS: CollectionName[] = ["plans", "companies", "users"];
