import { PageRequestError, paginate, parsePageRequest, type PageRequest } from "@/api/pagination";
import { createContainer } from "@/core/container";
import { ExportsController } from "./controllers/exports-controller";
import { FilesController } from "./controllers/files-controller";
import { PublicController } from "./controllers/public-controller";
import { SessionController } from "./controllers/session-controller";
import { SystemController } from "./controllers/system-controller";
import { ApiRouter, type HttpMethod } from "./controllers/router";
import { isEmptyChangeSet, type DatabaseDriver } from "./db/database-driver";
import { DatabaseDriverFactory } from "./db/driver-factory";
import { UnitOfWork } from "./db/unit-of-work";
import { BinaryResult } from "./http/binary-result";
import { ErrorMapper, HttpError } from "./http/http-error";
import { Mutex } from "./http/mutex";
import { RateLimiter } from "./http/rate-limiter";
import { ResponseSerializer } from "./http/serializer";
import { RequestSessionStore, SESSION_COOKIE, SessionCookie, readCookie } from "./http/session-cookie";
import { MailerFactory, type Mailer } from "./providers/email/mailer";
import { OutboxDispatcher } from "./providers/email/outbox-dispatcher";
import { ExporterRegistry } from "./providers/export/exporter";
import { FileStorageFactory, type FileStorage } from "./providers/storage/file-storage";

const API_PREFIX = "/api/v1";
/** Returned by a read-only pass whose action wanted to write. */
const NEEDS_COMMIT = Symbol("needs-commit");
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export interface ApiProviders {
  driver: DatabaseDriver;
  storage?: FileStorage;
  mailer?: Mailer;
  exporters?: ExporterRegistry;
  cookies?: SessionCookie;
  /** Base URL used in email links (default APP_URL, else the request origin). */
  appUrl?: string;
}

/**
 * HTTP kernel. For every request it:
 *   1. routes `/api/v1/{resource}/{action}` to a controller action,
 *   2. throttles sign-in and password-reset attempts,
 *   3. restores the caller's session from the signed cookie,
 *   4. opens a unit of work over the database and builds request-scoped services,
 *   5. runs the action, commits only the changed documents (nothing on error),
 *   6. sends the emails the request queued, runs after-commit tasks,
 *   7. serializes the result (JSON with secrets stripped, or a file) and updates the cookie;
 *      a list query called with pagination params returns one `Page` of it.
 */
export class ApiApplication {
  private readonly router: ApiRouter;
  private readonly lock = new Mutex();
  private readonly driver: DatabaseDriver;
  private readonly storage: FileStorage;
  private readonly exporters: ExporterRegistry;
  private readonly cookies: SessionCookie;
  private readonly outbox: OutboxDispatcher;
  private readonly appUrl?: string;
  /** 10 failed sign-ins per email+IP per 15 minutes. */
  private readonly loginThrottle = new RateLimiter(10, 15 * 60 * 1000);
  /** 5 reset emails per IP per hour. */
  private readonly resetThrottle = new RateLimiter(5, 60 * 60 * 1000);

  constructor(providers: ApiProviders | DatabaseDriver) {
    const p: ApiProviders = "load" in providers ? { driver: providers } : providers;
    this.driver = p.driver;
    this.storage = p.storage ?? FileStorageFactory.fromEnv();
    this.exporters = p.exporters ?? new ExporterRegistry();
    this.cookies = p.cookies ?? new SessionCookie();
    this.appUrl = p.appUrl ?? process.env.APP_URL;
    const mailer = p.mailer ?? MailerFactory.fromEnv();
    this.outbox = new OutboxDispatcher(this.driver, mailer);
    this.router = new ApiRouter()
      .registerServices()
      .register(new SessionController())
      .register(new FilesController())
      .register(new ExportsController())
      .register(new PublicController())
      .register(new SystemController({ database: this.driver.name, storage: this.storage, mailer, outbox: this.outbox }));
  }

  /** Process-wide instance. Rebuilt when a dev hot reload produces a new class, so edits take effect. */
  static shared(): ApiApplication {
    const g = globalThis as typeof globalThis & { __peoplixApi?: ApiApplication };
    if (!(g.__peoplixApi instanceof ApiApplication)) g.__peoplixApi = new ApiApplication({ driver: DatabaseDriverFactory.fromEnv() });
    return g.__peoplixApi;
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const secure = url.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
    let session: RequestSessionStore | undefined;
    let throttleKey: string | undefined;
    try {
      const method = this.method(req);
      const [resource, actionName] = this.segments(url);
      if (!resource) return this.json(200, { data: { version: "v1", endpoints: this.router.describe() } });
      const action = this.router.resolve(resource, actionName ?? "index", method);
      if (method === "POST") this.assertSameOrigin(req, url, !!action.multipart);

      const pageRequest = method === "GET" ? this.pageRequest(url) : undefined;
      let args: unknown[] = [];
      let form: FormData | undefined;
      if (action.multipart) form = await this.formBody(req);
      else args = method === "GET" ? this.queryArgs(url) : await this.bodyArgs(req);

      throttleKey = this.throttle(resource, actionName, args, ip);

      session = new RequestSessionStore(this.cookies.decode(readCookie(req.headers.get("cookie"), SESSION_COOKIE)));
      const sessionStore = session;
      const appUrl = this.appUrl ?? url.origin;
      /** One load → run → commit cycle. Without `commit`, returns NEEDS_COMMIT instead of committing changes. */
      const cycle = async (commit: boolean) => {
        const uow = new UnitOfWork(await this.driver.load());
        const services = createContainer("memory", { store: uow, session: sessionStore, appUrl });
        const after: (() => Promise<void>)[] = [];
        const raw = await action.run({
          services, args, form, request: req, ip, storage: this.storage, exporters: this.exporters,
          afterCommit: (task) => after.push(task),
        });
        const result = raw instanceof BinaryResult ? raw : this.page(ResponseSerializer.serialize(raw), pageRequest);
        const changes = uow.changes();
        if (!isEmptyChangeSet(changes)) {
          if (!commit) return NEEDS_COMMIT;
          await this.driver.apply(changes);
          await this.outbox.dispatch(changes).catch((e) => console.error("[mail] dispatch failed", e));
        }
        for (const task of after) await task().catch((e) => console.error("[api] after-commit task failed", e));
        return result;
      };
      // Reads run in parallel on the shared snapshot. Commands, and the rare read
      // that turns out to write (e.g. the first-run demo seed), run one at a time.
      const unlocked = action.kind === "query" ? await cycle(false) : NEEDS_COMMIT;
      const data = unlocked === NEEDS_COMMIT ? await this.lock.run(() => cycle(true)) : unlocked;
      if (throttleKey && resource === "auth" && actionName === "login") this.loginThrottle.reset(throttleKey);
      const res = data instanceof BinaryResult ? data.toResponse() : this.json(200, { data });
      return this.withSession(res, session.pending(), secure);
    } catch (e) {
      const { status, code, message } = ErrorMapper.toResponse(e);
      if (status === 401 && throttleKey) this.loginThrottle.hit(throttleKey);
      // A rejected request commits nothing, but still clears a session that turned out to be invalid.
      const pending = session?.pending();
      const res = this.json(status, { error: { code, message } });
      if (status === 429) res.headers.set("retry-after", "900");
      return this.withSession(res, pending?.value === null ? pending : undefined, secure);
    }
  }

  /** Brute-force protection for sign-in and reset emails. Returns the login throttle key. */
  private throttle(resource: string, action: string | undefined, args: unknown[], ip: string): string | undefined {
    if (resource !== "auth") return undefined;
    if (action === "login") {
      const key = `${ip}|${String(args[0] ?? "").trim().toLowerCase()}`;
      const wait = this.loginThrottle.retryAfter(key);
      if (wait) throw new HttpError(429, "RATE_LIMITED", `Too many failed sign-ins. Try again in ${Math.ceil(wait / 60)} minute(s).`);
      return key;
    }
    if (action === "requestPasswordReset") {
      const wait = this.resetThrottle.retryAfter(ip);
      if (wait) throw new HttpError(429, "RATE_LIMITED", "Too many reset requests. Try again later.");
      this.resetThrottle.hit(ip);
    }
    return undefined;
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

  /** Blocks cross-site form posts: commands must be JSON (or a multipart upload) from this origin. */
  private assertSameOrigin(req: Request, url: URL, multipart: boolean) {
    const type = req.headers.get("content-type") ?? "";
    const ok = multipart ? type.includes("multipart/form-data") : type.includes("application/json");
    if (!ok) throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", multipart ? "Upload files as multipart/form-data" : "Send commands as application/json");
    const origin = req.headers.get("origin");
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
    // Multipart is a "simple" request browsers send cross-site, so it must carry a matching Origin.
    if (multipart && !origin) throw new HttpError(403, "FORBIDDEN", "Missing Origin header");
    if (origin && new URL(origin).host !== host) throw new HttpError(403, "FORBIDDEN", "Cross-origin request blocked");
  }

  private async formBody(req: Request): Promise<FormData> {
    const length = Number(req.headers.get("content-length") ?? 0);
    if (length > MAX_UPLOAD_BYTES) throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The upload is too large");
    try {
      return await req.formData();
    } catch {
      throw new HttpError(400, "BAD_REQUEST", "Malformed upload");
    }
  }

  private queryArgs(url: URL): unknown[] {
    const raw = url.searchParams.get("args");
    return raw ? this.normalize(this.parseJson(raw)) : [];
  }

  private pageRequest(url: URL): PageRequest | undefined {
    try {
      return parsePageRequest(url.searchParams);
    } catch (e) {
      if (e instanceof PageRequestError) throw new HttpError(400, "BAD_REQUEST", e.message);
      throw e;
    }
  }

  /** Applies pagination to a serialized list result (after secrets are stripped). */
  private page(result: unknown, req: PageRequest | undefined): unknown {
    if (!req) return result;
    if (!Array.isArray(result)) throw new HttpError(400, "BAD_REQUEST", "This endpoint does not return a list, so it cannot be paginated");
    return paginate(result, req);
  }

  private async bodyArgs(req: Request): Promise<unknown[]> {
    const text = await req.text();
    if (!text) return [];
    if (text.length > 5_000_000) throw new HttpError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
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
