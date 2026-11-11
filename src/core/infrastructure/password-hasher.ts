/**
 * Password hashing contract. The server and tests use `ScryptHasher`
 * (node:crypto); this file has no runtime dependencies so client bundles
 * that import core types never pull in Node modules.
 */
export interface PasswordHasher {
  hash(plain: string): string;
  verify(plain: string, stored: string): boolean;
  /** True when `stored` should be re-hashed (legacy plaintext or weaker parameters). */
  needsRehash(stored: string): boolean;
}
