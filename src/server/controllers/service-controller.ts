import { API_CONTRACT, actionKind, type ResourceName } from "@/api/contract";
import { Controller, type Action, type RequestContext } from "./controller";

/**
 * Exposes one domain service over HTTP. The allow-list comes from the shared
 * API contract, so only methods listed there are callable; authorization,
 * tenant isolation and validation stay inside the service itself.
 */
export class ServiceController extends Controller {
  constructor(public override readonly resource: ResourceName) {
    super(resource);
  }

  action(name: string): Action | undefined {
    const kind = actionKind(this.resource, name);
    if (!kind) return undefined;
    return {
      kind,
      run: ({ services, args }: RequestContext) => {
        const service = services[this.resource] as unknown as Record<string, (...a: unknown[]) => unknown>;
        return service[name].apply(service, args);
      },
    };
  }

  endpoints() {
    const spec: { queries: readonly string[]; commands: readonly string[] } = API_CONTRACT[this.resource];
    return [
      ...spec.queries.map((name) => ({ name, kind: "query" as const })),
      ...spec.commands.map((name) => ({ name, kind: "command" as const })),
    ];
  }
}
