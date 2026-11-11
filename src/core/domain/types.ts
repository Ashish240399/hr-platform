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

export type ApprovalKind = "leave" | "expense" | "regularization";
export type ApproverRole = "manager" | "hr_admin" | "finance";

export interface CompanySettings {
  workWeek: number[]; // 0 = Sunday … 6 = Saturday
  shiftStart: string; // HH:mm
  shiftEnd: string; // HH:mm
  graceMinutes: number;
  currency: string;
  timezone: string;
  payrollDay: number; // day of month salaries are paid
  /** Send an email for every in-app notification (default on). */
  emailNotifications?: boolean;
  /** Notice period for resignations, in days (default 30). */
  noticePeriodDays?: number;
  /** Approval chain per request type (default: reporting manager only). */
  approvalFlows?: Partial<Record<ApprovalKind, ApproverRole[]>>;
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
  /** Set when HR confirms the employee after probation. */
  confirmedAt?: ISODate;
  photoFileId?: ID;
  personalEmail?: string;
  address?: string;
  bloodGroup?: string;
  maritalStatus?: "single" | "married" | "other";
  /** Statutory ids (India). Sensitive. */
  aadhaar?: string;
  uan?: string;
  esicNumber?: string;
  bankName?: string;
  ifsc?: string;
  nomineeName?: string;
  nomineeRelation?: string;
  shiftId?: ID;
  /** Bumped on password change/reset; older sessions stop working. */
  sessionVersion?: number;
  /** Approvals are routed to `toUserId` between these dates. */
  delegation?: { toUserId: ID; from: ISODate; to: ISODate };
}

/** Promotions, transfers, salary revisions … shown as a profile timeline. */
export interface EmploymentEvent extends TenantEntity {
  userId: ID;
  type: "joined" | "promotion" | "transfer" | "salary_revision" | "role_change" | "manager_change" | "confirmation" | "probation_extended" | "exit";
  effectiveDate: ISODate;
  details: string;
  byId?: ID;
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
  /** Geo-fence: when all three are set, web clock-in must happen within the radius. */
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
}

export interface Shift extends TenantEntity {
  name: string;
  start: string; // HH:mm
  end: string; // HH:mm, may be earlier than start for night shifts
  graceMinutes: number;
  color: string;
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
  /** Minutes worked beyond the shift length. */
  overtimeMinutes?: number;
  shiftId?: ID;
  /** Where the web clock-in happened (when the browser shared it). */
  clockInLat?: number;
  clockInLng?: number;
  source: "web" | "regularized" | "admin";
  note?: string;
}

export type ApprovalStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface ApprovalLogEntry {
  step: ApproverRole;
  by: ID;
  decision: "approved" | "rejected";
  at: ISODateTime;
  note?: string;
}

/** Multi-step approval progress stored on a request. */
export interface ApprovalState {
  steps: ApproverRole[];
  current: number;
  log: ApprovalLogEntry[];
}

/** Fields every approvable request shares. `awaitingMe` is computed per caller. */
export interface Approvable {
  approval?: ApprovalState;
  awaitingMe?: boolean;
}

export interface Regularization extends TenantEntity, Approvable {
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

export type LeaveAccrual = "upfront" | "monthly" | "quarterly";

export interface LeaveType extends TenantEntity {
  name: string;
  code: string;
  annualQuota: number;
  paid: boolean;
  carryForward: boolean;
  color: string;
  archived?: boolean;
  /** How the annual quota is credited (default: all on 1 January). */
  accrual?: LeaveAccrual;
  /** Joiners get a share proportional to the months left in the year. */
  prorate?: boolean;
  /** Most days that can roll into next year (when carryForward is on). */
  carryForwardLimit?: number;
  maxDaysPerRequest?: number;
  /** Apply at least this many days ahead. */
  minNoticeDays?: number;
  /** Unused days are paid out in the full & final settlement. */
  encashable?: boolean;
  /** System type credited by approved comp-off requests. */
  isCompOff?: boolean;
}

export interface LeaveRequest extends TenantEntity, Approvable {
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

/** Credit for working on a weekly off or holiday. */
export interface CompOff extends TenantEntity, Approvable {
  userId: ID;
  workedOn: ISODate;
  days: number; // 1 or 0.5
  reason: string;
  status: ApprovalStatus;
  reviewedBy?: ID;
  /** Credits lapse after this date. */
  expiresOn: ISODate;
}

export interface Holiday extends TenantEntity {
  name: string;
  date: ISODate;
  optional: boolean;
  /** Only for employees at this location (default: everyone). */
  locationId?: ID;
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
  /** PF / ESI paid by the employer on top of gross (informational). */
  employerContributions?: PayslipLine[];
  regime?: TaxRegime;
  /** Loan EMIs recovered in this payslip. */
  loanDeductions?: { loanId: ID; amount: number }[];
  /** Approved expense claims paid through this payslip. */
  reimbursementIds?: ID[];
}

export type TaxRegime = "new" | "old";

/** Employee's investment declaration for a financial year (e.g. "2026-27"). */
export interface TaxDeclaration extends TenantEntity {
  userId: ID;
  financialYear: string;
  regime: TaxRegime;
  section80C: number;
  section80D: number;
  homeLoanInterest: number;
  /** Annual rent paid, for the HRA exemption. */
  rentPaid: number;
  otherDeductions: number;
  status: "draft" | "submitted" | "verified" | "rejected";
  reviewedBy?: ID;
  reviewNote?: string;
}

export interface Loan extends TenantEntity {
  userId: ID;
  kind: "loan" | "advance";
  amount: number;
  /** Monthly recovery. */
  emi: number;
  /** First month (yyyy-MM) the EMI is deducted. */
  startMonth: string;
  reason: string;
  status: "requested" | "approved" | "rejected" | "closed";
  reviewedBy?: ID;
}

/** Full & final settlement for an exiting employee. */
export interface Settlement extends TenantEntity {
  userId: ID;
  separationId: ID;
  lastWorkingDay: ISODate;
  lines: { label: string; amount: number }[];
  net: number;
  status: "draft" | "approved" | "paid";
  approvedBy?: ID;
  paidAt?: ISODateTime;
}

export type ExpenseCategory = "travel" | "meals" | "internet" | "equipment" | "training" | "other";

export interface ExpenseClaim extends TenantEntity, Approvable {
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
  receiptFileId?: ID;
  /** Paid out with this payroll run instead of a separate transfer. */
  paidInRunId?: ID;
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
  /** Questions answered in both the self and the manager review. */
  questions?: string[];
}

export interface PerformanceReview extends TenantEntity {
  cycleId: ID;
  userId: ID;
  reviewerId?: ID;
  selfRating?: number;
  selfComment?: string;
  selfAnswers?: string[];
  managerRating?: number;
  managerComment?: string;
  managerAnswers?: string[];
  finalRating?: number;
  status: "pending_self" | "pending_manager" | "completed" | "published";
}

export interface OneOnOne extends TenantEntity {
  managerId: ID;
  userId: ID;
  date: ISODate;
  agenda: string;
  notes: string;
  actionItems: { text: string; done: boolean }[];
  status: "scheduled" | "completed" | "cancelled";
}

/** 360° / peer feedback. */
export interface Feedback extends TenantEntity {
  subjectId: ID;
  reviewerId: ID;
  requestedBy: ID;
  cycleId?: ID;
  message?: string;
  status: "requested" | "submitted" | "declined";
  rating?: number;
  strengths?: string;
  improvements?: string;
  /** Hide the reviewer's name from the subject. */
  anonymous: boolean;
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
  resumeFileId?: ID;
  coverNote?: string;
}

export interface InterviewScorecard {
  interviewerId: ID;
  rating: number;
  recommendation: "strong_yes" | "yes" | "no" | "strong_no";
  notes: string;
  submittedAt: ISODateTime;
}

export interface Interview extends TenantEntity {
  candidateId: ID;
  jobId: ID;
  interviewerIds: ID[];
  scheduledAt: ISODateTime;
  durationMinutes: number;
  mode: "video" | "phone" | "onsite";
  /** Meeting link or address. */
  where: string;
  round: string;
  status: "scheduled" | "completed" | "cancelled";
  scorecards: InterviewScorecard[];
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
  exitInterview?: {
    primaryReason: "compensation" | "growth" | "manager" | "work_life" | "relocation" | "higher_studies" | "other";
    wouldRejoin: boolean;
    rating: number;
    feedback: string;
    at: ISODateTime;
  };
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
  /** Attached file (PDF, scan …) in addition to or instead of `body`. */
  fileId?: ID;
  /** Electronic signatures: typed full name + time. */
  signatures?: { userId: ID; name: string; at: ISODateTime }[];
  requiresSignature?: boolean;
  templateId?: string;
}

export interface LetterTemplate extends TenantEntity {
  name: string;
  kind: "offer" | "appointment" | "confirmation" | "experience" | "relieving" | "custom";
  /** Text with {{placeholders}}, e.g. {{name}}, {{designation}}, {{joiningDate}}. */
  body: string;
  requiresSignature: boolean;
}

export type FilePurpose = "avatar" | "receipt" | "document" | "resume" | "attachment";

/** Metadata of a stored file; the bytes live in the storage provider under `storageKey`. */
export interface FileRecord extends BaseEntity {
  companyId: ID;
  uploadedBy?: ID;
  /** Employee the file is about (for access checks). */
  subjectUserId?: ID;
  purpose: FilePurpose;
  name: string;
  mimeType: string;
  size: number;
  storageKey: string;
}

/** Transactional outbox: emails are queued with the data change and sent after commit. */
export interface OutboxMessage extends BaseEntity {
  companyId?: ID;
  to: string;
  subject: string;
  text: string;
  html: string;
  status: "queued" | "sent" | "failed";
  attempts: number;
  error?: string;
  sentAt?: ISODateTime;
}

export interface PasswordReset extends BaseEntity {
  userId: ID;
  /** SHA-256 of the emailed token; the token itself is never stored. */
  tokenHash: string;
  expiresAt: ISODateTime;
  usedAt?: ISODateTime;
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
  employmentEvents: EmploymentEvent;
  shifts: Shift;
  compOffs: CompOff;
  taxDeclarations: TaxDeclaration;
  loans: Loan;
  settlements: Settlement;
  oneOnOnes: OneOnOne;
  feedback: Feedback;
  interviews: Interview;
  letterTemplates: LetterTemplate;
  files: FileRecord;
  outbox: OutboxMessage;
  passwordResets: PasswordReset;
}

export type CollectionName = keyof Collections;

/** Collections that are not tenant-scoped. */
export const GLOBAL_COLLECTIONS: CollectionName[] = ["plans", "companies", "users", "outbox", "passwordResets"];
