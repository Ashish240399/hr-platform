import type { ActionKind } from "@/api/contract";
import type { ServiceContainer } from "@/core/container";
import type { ExporterRegistry } from "../providers/export/exporter";
import type { FileStorage } from "../providers/storage/file-storage";

/** Everything an action needs to run one request. */
export interface RequestContext {
  /** Request-scoped services bound to the caller's session and a unit of work. */
  services: ServiceContainer;
  /** Positional arguments, as sent by the client (empty for multipart actions). */
  args: unknown[];
  /** Parsed body of a multipart upload. */
  form?: FormData;
  request: Request;
  /** Client IP (first X-Forwarded-For hop), for rate limits. */
  ip: string;
  storage: FileStorage;
  exporters: ExporterRegistry;
  /** Runs after the unit of work committed (e.g. deleting stored bytes). */
  afterCommit(task: () => Promise<void>): void;
}

export interface Action {
  kind: ActionKind;
  /** Accepts multipart/form-data instead of JSON (uploads). */
  multipart?: boolean;
  run(ctx: RequestContext): unknown;
}

/**
 * Base class of every API controller. A controller owns one URL resource
 * (`/api/v1/{resource}/...`) and maps action names to handlers. Queries are
 * served over GET and commands over POST; the router enforces that.
 */
export abstract class Controller {
  constructor(public readonly resource: string) {}

  /** The handler for `name`, or undefined when this controller has no such action. */
  abstract action(name: string): Action | undefined;

  /** Every action this controller serves, for the API index. */
  abstract endpoints(): { name: string; kind: ActionKind }[];
}

/** Controller whose actions are declared as a fixed table of handlers. */
export abstract class TableController extends Controller {
  protected abstract readonly actions: Record<string, Action>;

  action(name: string): Action | undefined {
    return Object.hasOwn(this.actions, name) ? this.actions[name] : undefined;
  }

  endpoints() {
    return Object.entries(this.actions).map(([name, a]) => ({ name, kind: a.kind }));
  }
}
