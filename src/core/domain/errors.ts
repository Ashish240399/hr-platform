export type ErrorCode = "VALIDATION" | "NOT_FOUND" | "FORBIDDEN" | "AUTH" | "CONFLICT" | "LIMIT";

export class DomainError extends Error {
  constructor(public readonly code: ErrorCode, message: string) {
    super(message);
    this.name = "DomainError";
  }
}

export const validation = (m: string) => new DomainError("VALIDATION", m);
export const notFound = (what: string) => new DomainError("NOT_FOUND", `${what} not found`);
export const forbidden = (m = "You do not have permission to do this") => new DomainError("FORBIDDEN", m);
export const conflict = (m: string) => new DomainError("CONFLICT", m);
export const authError = (m: string) => new DomainError("AUTH", m);
export const limitError = (m: string) => new DomainError("LIMIT", m);
