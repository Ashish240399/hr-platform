import { createHmac, timingSafeEqual } from "node:crypto";
import type { SessionStore } from "@/core/infrastructure/session-store";

export const SESSION_COOKIE = "peoplix_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const DEV_SECRET = "peoplix-dev-secret-change-me";

/**
 * Signs and verifies the session cookie (`base64url(payload).hmac`). The
 * cookie is HTTP-only, so page scripts cannot read or forge it.
 */
export class SessionCookie {
  private readonly secret: string;

  constructor(secret = process.env.SESSION_SECRET) {
    if (!secret && process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be set in production");
    this.secret = secret || DEV_SECRET;
  }

  private sign(payload: string) {
    return createHmac("sha256", this.secret).update(payload).digest("base64url");
  }

  encode(session: string): string {
    const payload = Buffer.from(session, "utf8").toString("base64url");
    return `${payload}.${this.sign(payload)}`;
  }

  /** Returns the raw session JSON, or null when missing or tampered with. */
  decode(cookie: string | undefined): string | null {
    if (!cookie) return null;
    const [payload, mac] = cookie.split(".");
    if (!payload || !mac) return null;
    const expected = Buffer.from(this.sign(payload));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    return Buffer.from(payload, "base64url").toString("utf8");
  }

  header(value: string | null, secure: boolean): string {
    const attrs = ["Path=/", "HttpOnly", "SameSite=Lax", ...(secure ? ["Secure"] : [])];
    if (value === null) return [`${SESSION_COOKIE}=`, "Max-Age=0", ...attrs].join("; ");
    return [`${SESSION_COOKIE}=${this.encode(value)}`, `Max-Age=${MAX_AGE_SECONDS}`, ...attrs].join("; ");
  }
}

/** Session store scoped to one HTTP request; remembers whether it changed. */
export class RequestSessionStore implements SessionStore {
  private changed = false;
  constructor(private value: string | null) {}

  read() {
    return this.value;
  }
  write(value: string | null) {
    if (value === this.value) return;
    this.value = value;
    this.changed = true;
  }
  /** The new value if the request changed the session, otherwise undefined. */
  pending(): { value: string | null } | undefined {
    return this.changed ? { value: this.value } : undefined;
  }
}

export function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return undefined;
}
