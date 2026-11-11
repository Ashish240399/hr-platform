/**
 * Last result of each live query, for stale-while-revalidate (see
 * useLiveQuery). Lives for the tab; scoped to one signed-in user.
 */
class QueryCache {
  static readonly MAX_ENTRIES = 150;
  /** Insertion order = recency, for eviction. */
  private readonly entries = new Map<string, unknown>();
  private scope: string | undefined;

  get<T>(key: string): T | undefined {
    return this.entries.get(key) as T | undefined;
  }

  remember(key: string, data: unknown) {
    this.entries.delete(key);
    this.entries.set(key, data);
    if (this.entries.size > QueryCache.MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }

  /** Whose data the cache holds; switching user (or impersonated company) drops it. */
  setScope(scope: string | undefined) {
    if (scope === this.scope) return;
    this.scope = scope;
    this.entries.clear();
  }

  clear() {
    this.entries.clear();
  }
}

export const queryCache = new QueryCache();
