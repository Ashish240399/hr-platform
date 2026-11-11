import { createContainer } from "@/core/container";
import { SessionController } from "./controllers/session-controller";
import { SystemController } from "./controllers/system-controller";
import { ApiRouter, type HttpMethod } from "./controllers/router";
import { isEmptyChangeSet, type DatabaseDriver } from "./db/database-driver";
import { DatabaseDriverFactory } from "./db/driver-factory";
import { UnitOfWork } from "./db/unit-of-work";
import { ErrorMapper, HttpError } from "./http/http-error";
import { Mutex } from "./http/mutex";
import { ResponseSerializer } from "./http/serializer";
import { RequestSessionStore, SESSION_COOKIE, SessionCookie, readCookie } from "./http/session-cookie";

const API_PREFIX = "/api/v1";

/**
 * HTTP kernel. For every request it:
 *   1. routes `/api/v1/{resource}/{action}` to a controller action,
 *   2. restores the caller's session from the signed cookie,
 *   3. opens a unit of work over the database and builds request-scoped services,
 *   4. runs the action, commits only the changed documents (nothing on error),
 *   5. serializes the result (secrets stripped) and updates the cookie.
 */
export class ApiApplication {
  private readonly router: ApiRouter;
  private readonly lock = new Mutex();

  constructor(
    private readonly driver: DatabaseDriver,
    private readonly cookies = new SessionCookie(),
  ) {
    this.router = new ApiRouter()
      .registerServices()
      .register(new SessionController())
      .register(new SystemController(driver.name));
  }

  /** Process-wide instance (kept across dev hot reloads). */
  static shared(): ApiApplication {
    const g = globalThis as typeof globalThis & { __peoplixApi?: ApiApplication };
    return (g.__peoplixApi ??= new ApiApplication(DatabaseDriverFactory.fromEnv()));
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const secure = url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    let session: RequestSessionStore | undefined;
    try {
      const method = this.method(req);
      const [resource, actionName] = this.segments(url);
      if (!resource) return this.json(200, { data: { version: "v1", endpoints: this.router.describe() } });
      const action = this.router.resolve(resource, actionName ?? "index", method);
      if (method === "POST") this.assertSameOrigin(req, url);
      const args = method === "GET" ? this.queryArgs(url) : await this.bodyArgs(req);

      session = new RequestSessionStore(this.cookies.decode(readCookie(req.headers.get("cookie"), SESSION_COOKIE)));
      const sessionStore = session;
      const data = await this.lock.run(async () => {
        const uow = new UnitOfWork(await this.driver.load());
        const services = createContainer("memory", { store: uow, session: sessionStore });
        const result = ResponseSerializer.serialize(await action.run({ services, args }));
        const changes = uow.changes();
        if (!isEmptyChangeSet(changes)) await this.driver.apply(changes);
        return result;
      });
      return this.withSession(this.json(200, { data }), session.pending(), secure);
    } catch (e) {
      const { status, code, message } = ErrorMapper.toResponse(e);
      // A rejected request commits nothing, but still clears a session that turned out to be invalid.
      const pending = session?.pending();
      return this.withSession(this.json(status, { error: { code, message } }), pending?.value === null ? pending : undefined, secure);
    }
  }

  /* ------------------------------------------------------------------ */

  private method(req: Request): HttpMethod {
    if (req.method === "GET" || req.method === "POST") return req.method;
    throw new HttpError(405, "METHOD_NOT_ALLOWED", "Only GET and POST are supported");
  }

  private segments(url: URL): string[] {
    const rest = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) : url.pathname;
    const parts = rest.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts.length > 2) throw new HttpError(404, "NOT_FOUND", "Unknown API path");
    return parts;
  }

  /** Blocks cross-site form posts: commands must be JSON from this origin. */
  private assertSameOrigin(req: Request, url: URL) {
    const type = req.headers.get("content-type") ?? "";
    if (!type.includes("application/json")) throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Send commands as application/json");
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
    if (origin && new URL(origin).host !== host) throw new HttpError(403, "FORBIDDEN", "Cross-origin request blocked");
  }

  private queryArgs(url: URL): unknown[] {
    const raw = url.searchParams.get("args");
    return raw ? this.normalize(this.parseJson(raw)) : [];
  }

  private async bodyArgs(req: Request): Promise<unknown[]> {
    const text = await req.text();
    if (!text) return [];
    const body = this.parseJson(text) as { args?: unknown };
    return this.normalize(body?.args ?? []);
  }

  private parseJson(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      throw new HttpError(400, "BAD_REQUEST", "Malformed JSON");
    }
  }

  /** JSON has no `undefined`; map null positional args back so service defaults apply. */
  private normalize(args: unknown): unknown[] {
    if (!Array.isArray(args)) throw new HttpError(400, "BAD_REQUEST", "`args` must be an array");
    return args.map((a) => (a === null ? undefined : a));
  }

  private json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }

  private withSession(res: Response, pending: { value: string | null } | undefined, secure: boolean): Response {
    if (pending) res.headers.append("set-cookie", this.cookies.header(pending.value, secure));
    return res;
  }
}
