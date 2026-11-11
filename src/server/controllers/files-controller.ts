import { validation } from "@/core/domain/errors";
import type { FilePurpose, FileRecord } from "@/core/domain/types";
import { FileService } from "@/core/services/files";
import { BinaryResult, contentMatches, INLINE_TYPES } from "../http/binary-result";
import { HttpError } from "../http/http-error";
import { TableController, type RequestContext } from "./controller";

/** Public view of a file record (the storage key stays on the server). */
export function publicFile(f: FileRecord) {
  return { id: f.id, name: f.name, mimeType: f.mimeType, size: f.size, purpose: f.purpose, subjectUserId: f.subjectUserId, createdAt: f.createdAt };
}

/** Reads and checks one uploaded file from a multipart form. */
export async function readUpload(form: FormData | undefined, field: string, purpose: FilePurpose, subjectUserId?: string) {
  const file = form?.get(field);
  if (!file || typeof file === "string") throw validation("Choose a file to upload");
  const meta = { name: file.name || "file", mimeType: file.type || "application/octet-stream", size: file.size, purpose, subjectUserId };
  FileService.validate(meta);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!contentMatches(bytes, meta.mimeType)) throw validation("The file content does not match its type");
  return { meta, bytes };
}

/**
 * POST /api/v1/files/upload    multipart: file, purpose, subjectUserId?
 * GET  /api/v1/files/download?args=["<id>"]        (add true as 2nd arg to view inline)
 * POST /api/v1/files/remove    {"args":["<id>"]}
 */
export class FilesController extends TableController {
  constructor() {
    super("files");
  }

  protected readonly actions = {
    upload: {
      kind: "command" as const,
      multipart: true,
      run: async ({ services, form, storage }: RequestContext) => {
        const purpose = String(form?.get("purpose") ?? "") as FilePurpose;
        const subject = String(form?.get("subjectUserId") ?? "") || undefined;
        const { meta, bytes } = await readUpload(form, "file", purpose, subject);
        const record = services.files.register(meta);
        await storage.put(record.storageKey, bytes, record.mimeType);
        return publicFile(record);
      },
    },
    download: {
      kind: "query" as const,
      run: async ({ services, args, storage }: RequestContext) => {
        const record = services.files.open(String(args[0] ?? ""));
        const bytes = await storage.get(record.storageKey);
        if (!bytes) throw new HttpError(404, "NOT_FOUND", "The file is missing from storage");
        return new BinaryResult(bytes, record.mimeType, record.name, args[1] === true && INLINE_TYPES.has(record.mimeType));
      },
    },
    remove: {
      kind: "command" as const,
      run: ({ services, args, storage, afterCommit }: RequestContext) => {
        const record = services.files.remove(String(args[0] ?? ""));
        afterCommit(() => storage.delete(record.storageKey));
        return { removed: true };
      },
    },
  };
}
