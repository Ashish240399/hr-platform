type IdSource = (scope: string) => string;
let override: IdSource | undefined;

function randomPart(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : Math.random().toString(36).slice(2, 18);
}

/** 64-bit FNV-1a as 16 hex chars; dependency-free so it runs in the browser too. */
function hash16(input: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < input.length; i++) {
    h ^= BigInt(input.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, "0");
}

/** New record id. `scope` (the collection) only matters inside `withDeterministicIds`. */
export function newId(prefix = "", scope = ""): string {
  const rnd = override ? override(scope) : randomPart();
  return prefix ? `${prefix}_${rnd}` : rnd;
}

/**
 * Runs `fn` with reproducible ids: the n-th record created in a collection
 * always gets the same id for the same `seed`. The demo seed uses this so
 * every server instance that seeds its own database (e.g. separate
 * serverless instances without a shared MongoDB) agrees on user and company
 * ids, and a session cookie issued by one instance is valid on the others.
 */
export function withDeterministicIds<T>(seed: string, fn: () => T): T {
  const counters = new Map<string, number>();
  const previous = override;
  override = (scope) => {
    const n = (counters.get(scope) ?? 0) + 1;
    counters.set(scope, n);
    return hash16(`${seed}:${scope}:${n}`);
  };
  try {
    return fn();
  } finally {
    override = previous;
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function nowIso(): string {
  return new Date().toISOString();
}
