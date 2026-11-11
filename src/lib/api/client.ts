import { API_CONTRACT, type ApiContract, type ApiEnvelope, type ResourceName, type SessionPayload } from "@/api/contract";
import { toSearchParams, type Page, type PageRequest } from "@/api/pagination";
import type { ServiceContainer } from "@/core/container";
import type { FilePurpose } from "@/core/domain/types";
import type { PublicJob } from "@/core/services/careers";

export interface UploadedFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  purpose: FilePurpose;
}

export interface PublicJobsPayload {
  company: { name: string; industry: string; country: string };
  jobs: PublicJob[];
}

/** Error returned by the API; `code` mirrors the server's domain error codes. */
export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Data-change notifications. Every successful command bumps the version so
 * live queries refetch; other open tabs are told over a BroadcastChannel.
 */
export class ChangeFeed {
  private version = 0;
  private readonly listeners = new Set<() => void>();
  private readonly channel =
    typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("peoplix:changes") : undefined;

  constructor() {
    this.channel?.addEventListener("message", () => this.bump());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = () => this.version;

  /** Local change: refresh this tab and notify the others. */
  publish() {
    this.bump();
    this.channel?.postMessage(this.version);
  }

  private bump() {
    this.version++;
    for (const l of this.listeners) l();
  }
}

/** Thin HTTP client for /api/v1. Use the typed `api` object below rather than this directly. */
export class ApiClient {
  /** How long an identical read is shared when no data changed in between. */
  static readonly READ_REUSE_MS = 2000;
  private readonly reads = new Map<string, { version: number; at: number; promise: Promise<unknown> }>();

  constructor(private readonly baseUrl = "/api/v1", readonly changes = new ChangeFeed()) {}

  query<T>(resource: string, action: string, args: unknown[] = []): Promise<T> {
    const qs = args.length ? `?args=${encodeURIComponent(JSON.stringify(args))}` : "";
    return this.read<T>(this.path(resource, action) + qs);
  }

  /**
   * GET with request sharing: many components on one screen ask for the same
   * data (the directory, notifications, the session …). Identical reads that
   * are in flight, or finished within READ_REUSE_MS with no data change since,
   * share one network request. Any command bumps the change version, so the
   * next read always goes to the server.
   */
  private read<T>(url: string, fresh = false): Promise<T> {
    const version = this.changes.getVersion();
    const now = Date.now();
    const hit = this.reads.get(url);
    if (!fresh && hit && hit.version === version && now - hit.at < ApiClient.READ_REUSE_MS) return hit.promise as Promise<T>;
    if (this.reads.size > 200) {
      for (const [k, v] of this.reads) if (v.version !== version || now - v.at >= ApiClient.READ_REUSE_MS) this.reads.delete(k);
    }
    const promise = this.send<T>("GET", url);
    this.reads.set(url, { version, at: now, promise });
    // Never share a failure: the next caller retries.
    promise.catch(() => {
      if (this.reads.get(url)?.promise === promise) this.reads.delete(url);
    });
    return promise;
  }

  /** One page of a list query; filtering, search and slicing run on the server. */
  page<T>(resource: string, action: string, req: PageRequest, args: unknown[] = []): Promise<Page<T>> {
    const params = toSearchParams(req);
    if (args.length) params.set("args", JSON.stringify(args));
    const qs = params.toString();
    return this.read<Page<T>>(this.path(resource, action) + (qs ? `?${qs}` : ""));
  }

  async command<T>(resource: string, action: string, args: unknown[] = []): Promise<T> {
    const out = await this.send<T>("POST", this.path(resource, action), { args });
    this.changes.publish();
    return out;
  }

  /** The signed-in session; `fresh` skips request sharing. */
  session(fresh = false): Promise<SessionPayload> {
    return this.read<SessionPayload>(this.path("session", ""), fresh);
  }

  resetDemo(): Promise<void> {
    return this.command<void>("system", "reset");
  }

  /** Uploads a file; returns its id to attach to a record (receipt, photo, document, resume …). */
  async upload(file: File, purpose: FilePurpose, subjectUserId?: string): Promise<UploadedFile> {
    const form = new FormData();
    form.set("file", file);
    form.set("purpose", purpose);
    if (subjectUserId) form.set("subjectUserId", subjectUserId);
    return this.send<UploadedFile>("POST", this.path("files", "upload"), form);
  }

  removeFile(id: string): Promise<void> {
    return this.command<void>("files", "remove", [id]);
  }

  /** URL that downloads (or, with inline, displays) a stored file; the session cookie authorises it. */
  fileUrl(id: string, inline = false): string {
    return `${this.path("files", "download")}?args=${encodeURIComponent(JSON.stringify(inline ? [id, true] : [id]))}`;
  }

  /** URL that downloads a report export. */
  exportUrl(dataset: string, params: Record<string, string | undefined> = {}, format = "csv"): string {
    return `${this.path("exports", "download")}?args=${encodeURIComponent(JSON.stringify([dataset, params, format]))}`;
  }

  /** Careers site (no sign-in). */
  publicJobs(slug: string): Promise<PublicJobsPayload> {
    return this.query<PublicJobsPayload>("public", "jobs", [slug]);
  }

  applyForJob(fields: Record<string, string>, resume?: File): Promise<{ received: true }> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    if (resume) form.set("resume", resume);
    return this.send("POST", this.path("public", "apply"), form);
  }

  private path(resource: string, action: string) {
    return [this.baseUrl, resource, action].filter(Boolean).map((p, i) => (i === 0 ? p : encodeURIComponent(p))).join("/");
  }

  private async send<T>(method: "GET" | "POST", url: string, body?: unknown): Promise<T> {
    let res: Response;
    const multipart = typeof FormData !== "undefined" && body instanceof FormData;
    try {
      res = await fetch(url, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: body === undefined || multipart ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : multipart ? (body as FormData) : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "NETWORK", "Can't reach the server. Check your connection and try again.");
    }
    const envelope = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!res.ok || !envelope || "error" in envelope) {
      const err = envelope && "error" in envelope ? envelope.error : { code: "HTTP", message: `Request failed (${res.status})` };
      // Session expired or revoked: let the shell re-read the session and redirect.
      if (res.status === 401) this.changes.publish();
      throw new ApiError(res.status, err.code, err.message);
    }
    return (envelope.data ?? undefined) as T;
  }
}

/* ------------------------------------------------------------------ */
/* Typed facade generated from the shared contract                     */
/* ------------------------------------------------------------------ */

type Remote<F> = F extends (...args: infer A) => infer R ? (...args: A) => Promise<Awaited<R>> : never;
type ExposedMethod<R extends ResourceName> = ApiContract[R]["queries"][number] | ApiContract[R]["commands"][number];

/** `api.leave.apply(...)` has the same signature as `LeaveService.apply`, but returns a Promise. */
export type RemoteApi = {
  [R in ResourceName]: { [M in ExposedMethod<R>]: Remote<ServiceContainer[R][M & keyof ServiceContainer[R]]> };
};

type PagedRemote<F> = F extends (...args: infer A) => infer R
  ? Awaited<R> extends readonly (infer E)[]
    ? (req: PageRequest, ...args: A) => Promise<Page<E>>
    : never
  : never;
type ListQuery<R extends ResourceName> = {
  [M in ApiContract[R]["queries"][number]]: PagedRemote<ServiceContainer[R][M & keyof ServiceContainer[R]]> extends never ? never : M;
}[ApiContract[R]["queries"][number]];

/** `api.paged.employees.directory({ page: 2, q: "ria" }, true)`: the same query, one page at a time. */
export type PagedApi = {
  [R in ResourceName]: { [M in ListQuery<R>]: PagedRemote<ServiceContainer[R][M & keyof ServiceContainer[R]]> };
};

function createPagedApi(client: ApiClient): PagedApi {
  const out: Record<string, Record<string, (req: PageRequest, ...args: unknown[]) => Promise<unknown>>> = {};
  for (const [resource, spec] of Object.entries(API_CONTRACT) as [string, { queries: readonly string[] }][]) {
    out[resource] = Object.fromEntries(spec.queries.map((q) => [q, (req: PageRequest, ...args: unknown[]) => client.page(resource, q, req, args)]));
  }
  return out as unknown as PagedApi;
}

function createApi(client: ApiClient): RemoteApi & { paged: PagedApi } {
  const out: Record<string, Record<string, (...args: unknown[]) => Promise<unknown>>> = {};
  for (const [resource, spec] of Object.entries(API_CONTRACT) as [string, { queries: readonly string[]; commands: readonly string[] }][]) {
    const methods: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
    for (const q of spec.queries) methods[q] = (...args) => client.query(resource, q, args);
    for (const c of spec.commands) methods[c] = (...args) => client.command(resource, c, args);
    out[resource] = methods;
  }
  return Object.assign(out as unknown as RemoteApi, { paged: createPagedApi(client) });
}

export const apiClient = new ApiClient();
export const api = createApi(apiClient);
