import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { PasswordHasher } from "./password-hasher";

const PREFIX = "scrypt";
const KEY_LENGTH = 32;

/**
 * scrypt password hashes stored as `scrypt$N$salt$hash` (base64url).
 * Values without the prefix are treated as legacy plaintext from the
 * browser-only demo: they still verify once and are re-hashed on sign-in.
 */
export class ScryptHasher implements PasswordHasher {
  /** N = CPU/memory cost. 2^14 in production; tests lower it via PASSWORD_HASH_COST. */
  constructor(private readonly cost = Number(process.env.PASSWORD_HASH_COST) || 16384) {}

  hash(plain: string): string {
    const salt = randomBytes(16);
    const key = scryptSync(plain, salt, KEY_LENGTH, { N: this.cost, maxmem: 64 * 1024 * 1024 });
    return [PREFIX, this.cost, salt.toString("base64url"), key.toString("base64url")].join("$");
  }

  verify(plain: string, stored: string): boolean {
    if (!stored) return false;
    if (!stored.startsWith(`${PREFIX}$`)) return safeEqual(Buffer.from(plain), Buffer.from(stored));
    const [, n, salt, key] = stored.split("$");
    const expected = Buffer.from(key, "base64url");
    const actual = scryptSync(plain, Buffer.from(salt, "base64url"), expected.length, { N: Number(n), maxmem: 64 * 1024 * 1024 });
    return safeEqual(actual, expected);
  }

  needsRehash(stored: string): boolean {
    if (!stored.startsWith(`${PREFIX}$`)) return true;
    return Number(stored.split("$")[1]) < this.cost;
  }
}

function safeEqual(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}
