import type { KeyValueStore } from "./kv-store";

/**
 * Where the caller's raw session lives. The browser/test container keeps it
 * in the key-value store; the API server keeps it in a signed cookie that is
 * scoped to one HTTP request (see `RequestSessionStore`).
 */
export interface SessionStore {
  read(): string | null;
  write(value: string | null): void;
}

export class KeyValueSessionStore implements SessionStore {
  constructor(private readonly store: KeyValueStore, private readonly key = "session") {}
  read() {
    return this.store.get(this.key);
  }
  write(value: string | null) {
    if (value === null) this.store.remove(this.key);
    else this.store.set(this.key, value);
  }
}
