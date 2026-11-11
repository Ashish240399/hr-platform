import type { SessionPayload } from "@/api/contract";
import type { ServiceContainer } from "@/core/container";
import { TableController, type RequestContext } from "./controller";

/** GET /api/v1/session: who is signed in and what they can open. */
export class SessionController extends TableController {
  constructor() {
    super("session");
  }

  protected readonly actions = {
    index: { kind: "query" as const, run: ({ services }: RequestContext) => SessionController.snapshot(services) },
  };

  static snapshot(s: ServiceContainer): SessionPayload {
    const user = s.auth.current();
    const company = s.ctx.company();
    const modules = s.ctx.effectiveModules();
    return {
      user,
      impersonator: s.auth.impersonator(),
      company,
      plan: s.ctx.plan(company),
      modules,
      accessible: modules.filter((m) => s.ctx.canAccess(m)),
    };
  }
}
