import { forbidden } from "@/core/domain/errors";
import { TableController, type RequestContext } from "./controller";

/** Operational endpoints: health check and demo-data reset. */
export class SystemController extends TableController {
  constructor(private readonly driverName: string, private readonly env: NodeJS.ProcessEnv = process.env) {
    super("system");
  }

  private get resetAllowed() {
    return this.env.NODE_ENV !== "production" || this.env.ALLOW_DEMO_RESET === "true";
  }

  protected readonly actions = {
    /** GET /api/v1/system/health */
    health: { kind: "query" as const, run: () => ({ status: "ok", database: this.driverName, demoReset: this.resetAllowed }) },
    /** POST /api/v1/system/reset: wipe the database and restore the demo data. */
    reset: {
      kind: "command" as const,
      run: ({ services }: RequestContext) => {
        if (!this.resetAllowed) throw forbidden("Demo reset is disabled on this server");
        services.reset();
      },
    },
  };
}
