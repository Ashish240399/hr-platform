import { forbidden, notFound, validation } from "../domain/errors";
import type { FilePurpose, FileRecord, User } from "../domain/types";
import { newId } from "../infrastructure/ids";
import type { ServiceContext } from "./context";

const MB = 1024 * 1024;
const IMAGES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const DOCS = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
];

/** What each kind of upload may be. Kept in core so the UI can show the same limits. */
export const FILE_RULES: Record<FilePurpose, { maxBytes: number; types: string[]; label: string }> = {
  avatar: { maxBytes: 2 * MB, types: IMAGES, label: "PNG, JPEG, WebP or GIF up to 2 MB" },
  receipt: { maxBytes: 10 * MB, types: [...IMAGES, "application/pdf"], label: "Image or PDF up to 10 MB" },
  document: { maxBytes: 20 * MB, types: [...IMAGES, ...DOCS], label: "PDF, Word, Excel, CSV, text or image up to 20 MB" },
  resume: { maxBytes: 5 * MB, types: ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"], label: "PDF or Word up to 5 MB" },
  attachment: { maxBytes: 10 * MB, types: [...IMAGES, ...DOCS], label: "Document or image up to 10 MB" },
};

export interface UploadMeta {
  name: string;
  mimeType: string;
  size: number;
  purpose: FilePurpose;
  subjectUserId?: string;
}

const safeName = (name: string) =>
  (name.split(/[\\/]/).pop() ?? "file").replace(/[^\w.\- ]+/g, "_").replace(/\s+/g, "-").slice(-80) || "file";

/**
 * File metadata and access rules. The bytes are stored by a FileStorage
 * provider (local disk now, S3 later) under `storageKey`; this service
 * decides who may upload and download what.
 */
export class FileService {
  constructor(private readonly ctx: ServiceContext) {}

  static validate(meta: UploadMeta) {
    const rule = FILE_RULES[meta.purpose];
    if (!rule) throw validation("Unknown upload type");
    if (!meta.size) throw validation("The file is empty");
    if (meta.size > rule.maxBytes) throw validation(`The file is too large (${rule.label})`);
    if (!rule.types.includes(meta.mimeType)) throw validation(`This file type is not allowed (${rule.label})`);
  }

  private record(companyId: string, meta: UploadMeta, uploadedBy?: string): FileRecord {
    FileService.validate(meta);
    const id = newId();
    const name = safeName(meta.name);
    return this.ctx.repo("files").create({
      id,
      companyId,
      uploadedBy,
      subjectUserId: meta.subjectUserId,
      purpose: meta.purpose,
      name,
      mimeType: meta.mimeType,
      size: meta.size,
      storageKey: `${companyId}/${meta.purpose}/${id}-${name}`,
    });
  }

  /** Registers an upload by a signed-in employee. */
  register(meta: UploadMeta): FileRecord {
    const actor = this.ctx.requireActor();
    const companyId = this.ctx.companyId();
    let subject = meta.subjectUserId || undefined;
    if (meta.purpose === "avatar" || meta.purpose === "receipt") subject ??= actor.id;
    if (subject && subject !== actor.id) {
      const target = this.ctx.repo("users").findById(subject);
      if (!target || target.companyId !== companyId) throw validation("Employee not found");
      if (actor.role !== "hr_admin") throw forbidden("Only HR can upload files for someone else");
    }
    if (meta.purpose === "document" && actor.role !== "hr_admin") throw forbidden("Only HR can upload documents");
    if (meta.purpose === "resume" && actor.role !== "hr_admin" && actor.role !== "recruiter") throw forbidden("Recruiters only");
    return this.record(companyId, { ...meta, subjectUserId: subject }, actor.id);
  }

  /** Registers an upload from the public careers page (no account). */
  registerPublic(companyId: string, meta: UploadMeta): FileRecord {
    if (meta.purpose !== "resume") throw forbidden();
    return this.record(companyId, meta);
  }

  private canRead(file: FileRecord, actor: User): boolean {
    if (actor.companyId !== file.companyId) return false;
    if (actor.role === "hr_admin" || file.uploadedBy === actor.id || file.subjectUserId === actor.id) return true;
    switch (file.purpose) {
      case "avatar":
        return true;
      case "document": {
        const docs = this.ctx.repo("documents").findAll({ where: { companyId: file.companyId, fileId: file.id } });
        return docs.some((d) => !d.userId || d.userId === actor.id);
      }
      case "receipt": {
        if (actor.role === "finance") return true;
        const owner = file.subjectUserId;
        if (!owner) return false;
        const users = this.ctx.repo("users").findAll({ where: { companyId: file.companyId } });
        // Managers anywhere above the owner may see the receipt.
        for (let m = users.find((u) => u.id === owner)?.managerId, guard = 0; m && guard < 50; m = users.find((u) => u.id === m)?.managerId, guard++)
          if (m === actor.id) return true;
        return false;
      }
      case "resume": {
        if (actor.role === "recruiter") return true;
        const candidates = this.ctx.repo("candidates").findAll({ where: { companyId: file.companyId, resumeFileId: file.id } });
        return candidates.some((c) => {
          const job = this.ctx.repo("jobs").findById(c.jobId);
          if (job?.hiringManagerId === actor.id) return true;
          return this.ctx.repo("interviews").findAll({ where: { candidateId: c.id } }).some((i) => i.interviewerIds.includes(actor.id));
        });
      }
      default:
        return false;
    }
  }

  /** Metadata for a download, after the access check. */
  open(id: string): FileRecord {
    const actor = this.ctx.requireActor();
    const file = this.ctx.repo("files").findById(String(id ?? ""));
    if (!file || !this.canRead(file, actor)) throw notFound("File");
    return file;
  }

  /** Deletes the record; the caller removes the bytes from storage. */
  remove(id: string): FileRecord {
    const actor = this.ctx.requireActor();
    const file = this.open(id);
    if (actor.role !== "hr_admin" && file.uploadedBy !== actor.id) throw forbidden();
    this.ctx.repo("files").delete(id);
    return file;
  }
}
