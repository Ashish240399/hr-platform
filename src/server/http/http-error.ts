import { DomainError, type ErrorCode } from "@/core/domain/errors";

/** Error raised by the HTTP layer itself (routing, method, body parsing). */
export class HttpError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "HttpError";
  }
}

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION: 400,
  AUTH: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  LIMIT: 422,
};

const NOT_CONFIGURED = new Set(["StorageNotConfiguredError", "MailerNotConfiguredError", "ExportNotAvailableError"]);

/** Translates any thrown value into an HTTP status and a safe public message. */
export class ErrorMapper {
  static toResponse(e: unknown): { status: number; code: string; message: string } {
    if (e instanceof HttpError) return { status: e.status, code: e.code, message: e.message };
    if (e instanceof DomainError) return { status: STATUS_BY_CODE[e.code] ?? 400, code: e.code, message: e.message };
    // Provider stubs (S3, SES, Excel) that have not been implemented yet.
    if (e instanceof Error && NOT_CONFIGURED.has(e.name)) return { status: 501, code: "NOT_CONFIGURED", message: e.message };
    console.error("[api] unexpected error", e);
    return { status: 500, code: "INTERNAL", message: "Something went wrong. Please try again." };
  }
}
