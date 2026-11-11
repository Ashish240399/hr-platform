import { timingSafeEqual } from "node:crypto";
import { forbidden } from "@/core/domain/errors";
import { ConsoleMailer, type Mailer } from "../providers/email/mailer";
import type { OutboxDispatcher } from "../providers/email/outbox-dispatcher";
import type { FileStorage } from "../providers/storage/file-storage";
import { TableController, type RequestContext } from "./controller";

const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Operational endpoints: health, demo reset, scheduled jobs and the dev mailbox. */
export class SystemController extends TableController {
  constructor(
    private readonly info: { database: string; storage: FileStorage; mailer: Mailer; outbox: OutboxDispatcher },
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    super("system");
  }

  private get production() {
    return this.env.NODE_ENV === "production";
  }

  private get resetAllowed() {
    return !this.production || this.env.ALLOW_DEMO_RESET === "true";
  }

  /** Cron calls carry `Authorization: Bearer $CRON_SECRET` (Vercel Cron does this) or `x-cron-secret`. */
  private assertScheduler({ request, services }: RequestContext) {
    const secret = this.env.CRON_SECRET;
    const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? request.headers.get("x-cron-secret") ?? "";
    if (secret && given && safeEqual(given, secret)) return;
    if (services.auth.current()?.role === "super_admin") return;
    if (!secret && !this.production) return;
    throw forbidden("Scheduler secret required");
  }

  private runJobs(ctx: RequestContext, force: boolean) {
    this.assertScheduler(ctx);
    const result = ctx.services.dailyJobs.run(force);
    ctx.afterCommit(async () => {
      await this.info.outbox.flushPending();
    });
    return result;
  }

  protected readonly actions = {
    /** GET /api/v1/system/health */
    health: {
      kind: "query" as const,
      run: () => ({
        status: "ok",
        database: this.info.database,
        storage: this.info.storage.name,
        email: this.info.mailer.name,
        demoReset: this.resetAllowed,
      }),
    },
    /** POST /api/v1/system/reset: wipe the database and restore the demo data. */
    reset: {
      kind: "command" as const,
      run: ({ services }: RequestContext) => {
        if (!this.resetAllowed) throw forbidden("Demo reset is disabled on this server");
        services.reset();
      },
    },
    /** GET /api/v1/system/cron: entry point for schedulers that only send GET (Vercel Cron). Secret-protected. */
    cron: { kind: "query" as const, run: (ctx: RequestContext) => this.runJobs(ctx, false) },
    /** POST /api/v1/system/runDailyJobs {"args":[force?]} */
    runDailyJobs: { kind: "command" as const, run: (ctx: RequestContext) => this.runJobs(ctx, ctx.args[0] === true) },
    /** GET /api/v1/system/outbox: emails the console mailer "sent" (development only). */
    outbox: {
      kind: "query" as const,
      run: () => {
        if (this.production) throw forbidden("Not available in production");
        return this.info.mailer instanceof ConsoleMailer ? this.info.mailer.recent : [];
      },
    },
  };
}
