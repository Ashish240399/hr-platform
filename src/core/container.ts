import { EventBus } from "./infrastructure/event-bus";
import { BrowserLocalStorage, InMemoryStore, type KeyValueStore } from "./infrastructure/kv-store";
import { KeyValueSessionStore, type SessionStore } from "./infrastructure/session-store";
import { KeyValueRepositoryFactory } from "./repositories/key-value-repository";
import { AnalyticsService } from "./services/analytics";
import { AuthService } from "./services/auth";
import { ServiceContext } from "./services/context";
import { ExpenseService, PayrollService } from "./services/money";
import { EmployeeService, OrganizationService, WorkspaceService } from "./services/people";
import { PlatformService } from "./services/platform";
import { LifecycleService, PerformanceService, RecognitionService, RecruitmentService } from "./services/talent";
import { AttendanceService, LeaveService, TimesheetService } from "./services/time";
import { AnnouncementService, AssetService, AuditService, DocumentService, HelpdeskService } from "./services/workplace";
import { ensureSeeded } from "./seed/seed";

export type Driver = "local" | "memory";

export interface ContainerOptions {
  /** Backing key-value store. Defaults to one chosen by `driver`. */
  store?: KeyValueStore;
  /** Where the caller's session lives. Defaults to the key-value store. */
  session?: SessionStore;
}

/**
 * Composition root: the only place that wires storage, session and services.
 * The API server builds one per request over a unit-of-work store; tests use
 * the in-memory driver.
 */
export function createContainer(driver: Driver = "memory", storeOrOptions?: KeyValueStore | ContainerOptions) {
  const options: ContainerOptions =
    storeOrOptions && "get" in storeOrOptions ? { store: storeOrOptions } : (storeOrOptions ?? {});
  const kv = options.store ?? (driver === "local" ? new BrowserLocalStorage("peoplix") : new InMemoryStore());
  const sessions = options.session ?? new KeyValueSessionStore(kv);
  const repos = new KeyValueRepositoryFactory(kv);
  const bus = new EventBus();
  const ctx = new ServiceContext(repos, bus, sessions);
  ensureSeeded(repos, kv);

  return {
    ctx,
    bus,
    repos,
    store: kv,
    auth: new AuthService(ctx),
    platform: new PlatformService(ctx),
    workspace: new WorkspaceService(ctx),
    employees: new EmployeeService(ctx),
    organization: new OrganizationService(ctx),
    attendance: new AttendanceService(ctx),
    leave: new LeaveService(ctx),
    timesheets: new TimesheetService(ctx),
    payroll: new PayrollService(ctx),
    expenses: new ExpenseService(ctx),
    performance: new PerformanceService(ctx),
    recognition: new RecognitionService(ctx),
    recruitment: new RecruitmentService(ctx),
    lifecycle: new LifecycleService(ctx),
    announcements: new AnnouncementService(ctx),
    documents: new DocumentService(ctx),
    helpdesk: new HelpdeskService(ctx),
    assets: new AssetService(ctx),
    analytics: new AnalyticsService(ctx),
    audit: new AuditService(ctx),
    /** Wipe all data and re-seed the demo data. */
    reset() {
      for (const key of kv.keys("")) kv.remove(key);
      sessions.write(null);
      repos.invalidateAll();
      ensureSeeded(repos, kv);
      bus.emit({ collection: "*", type: "reset" });
    },
  };
}

export type ServiceContainer = ReturnType<typeof createContainer>;
