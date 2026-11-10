/** Minimal key-value contract. Storage drivers implement this. */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(prefix: string): string[];
}

export class InMemoryStore implements KeyValueStore {
  private map = new Map<string, string>();
  get(key: string) {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string) {
    this.map.set(key, value);
  }
  remove(key: string) {
    this.map.delete(key);
  }
  keys(prefix: string) {
    return [...this.map.keys()].filter((k) => k.startsWith(prefix));
  }
}

export class BrowserLocalStorage implements KeyValueStore {
  constructor(private readonly namespace = "peoplix") {}
  private k(key: string) {
    return `${this.namespace}:${key}`;
  }
  get(key: string) {
    try {
      return window.localStorage.getItem(this.k(key));
    } catch {
      return null;
    }
  }
  set(key: string, value: string) {
    window.localStorage.setItem(this.k(key), value);
  }
  remove(key: string) {
    window.localStorage.removeItem(this.k(key));
  }
  keys(prefix: string) {
    const out: string[] = [];
    const full = this.k(prefix);
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(full)) out.push(key.slice(this.namespace.length + 1));
    }
    return out;
  }
}
