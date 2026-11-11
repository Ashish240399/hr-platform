import { HttpError } from "../http/http-error";
import { RateLimiter } from "../http/rate-limiter";
import { TableController, type RequestContext } from "./controller";
import { readUpload } from "./files-controller";

/**
 * Endpoints that need no sign-in: the careers site.
 *
 * GET  /api/v1/public/jobs?args=["acme"]
 * POST /api/v1/public/apply   multipart: slug, jobId, name, email, phone?, coverNote?, resume?
 */
export class PublicController extends TableController {
  private readonly applications = new RateLimiter(5, 60 * 60 * 1000);

  constructor() {
    super("public");
  }

  protected readonly actions = {
    jobs: {
      kind: "query" as const,
      run: ({ services, args }: RequestContext) => services.careers.jobs(String(args[0] ?? "")),
    },
    apply: {
      kind: "command" as const,
      multipart: true,
      run: async ({ services, form, storage, ip }: RequestContext) => {
        const wait = this.applications.retryAfter(ip);
        if (wait) throw new HttpError(429, "RATE_LIMITED", `Too many applications. Try again in ${Math.ceil(wait / 60)} minute(s).`);
        this.applications.hit(ip);
        const field = (k: string) => {
          const v = form?.get(k);
          return typeof v === "string" ? v : undefined;
        };
        const slug = field("slug") ?? "";
        const companyId = services.careers.companyId(slug);
        let resumeFileId: string | undefined;
        const resume = form?.get("resume");
        if (resume && typeof resume !== "string" && resume.size > 0) {
          const { meta, bytes } = await readUpload(form, "resume", "resume");
          const record = services.files.registerPublic(companyId, meta);
          await storage.put(record.storageKey, bytes, record.mimeType);
          resumeFileId = record.id;
        }
        return services.careers.apply(slug, {
          jobId: field("jobId") ?? "",
          name: field("name") ?? "",
          email: field("email") ?? "",
          phone: field("phone") || undefined,
          coverNote: field("coverNote") || undefined,
          website: field("website") || undefined,
          resumeFileId,
        });
      },
    },
  };
}
