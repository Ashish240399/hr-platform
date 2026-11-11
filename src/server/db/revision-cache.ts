import { applyChangeSet, type ChangeSet, type DatabaseSnapshot } from "./database-driver";

/** The storage operations the cache needs; MongoDriver supplies the real ones. */
export interface RevisionedStore {
  /** Current database revision (0 when nothing was ever written). One tiny query. */
  readRevision(): Promise<number>;
  /** Every collection and meta value. Expensive. */
  readAll(): Promise<DatabaseSnapshot>;
  /** Writes `changes`, then atomically increments the revision and returns the new value. */
  write(changes: ChangeSet): Promise<number>;
}

/**
 * Per-process snapshot cache for a shared database.
 *
 * Every write anywhere increments one revision number in the database. A
 * request reads only that number; while it matches the cached snapshot, the
 * snapshot is reused instead of reading every collection again. Another
 * instance's write changes the number, so the next request here reloads.
 *
 * - The revision is read *before* the full load and the snapshot is tagged
 *   with it, so a write that lands during the load is seen as stale next time.
 * - Concurrent requests share one revision check and one reload.
 * - After its own write, the process patches the cached snapshot in place of
 *   a reload when nobody else wrote in between (new revision = old + 1).
 */
export class RevisionCache {
  private cached: { revision: number; snapshot: DatabaseSnapshot } | null = null;
  private check: Promise<number> | null = null;
  private reload: { revision: number; promise: Promise<DatabaseSnapshot> } | null = null;

  constructor(private readonly store: RevisionedStore) {}

  async load(): Promise<DatabaseSnapshot> {
    const revision = await this.currentRevision();
    if (this.cached && this.cached.revision === revision) return this.cached.snapshot;
    if (!this.reload || this.reload.revision !== revision) {
      const promise = this.store.readAll().then((snapshot) => {
        // Keep the newest: a slower reload must not replace a newer snapshot.
        if (!this.cached || this.cached.revision <= revision) this.cached = { revision, snapshot };
        return snapshot;
      });
      const entry = { revision, promise };
      this.reload = entry;
      promise.then(
        () => this.reload === entry && (this.reload = null),
        () => this.reload === entry && (this.reload = null),
      );
    }
    return this.reload.promise;
  }

  async apply(changes: ChangeSet): Promise<void> {
    const before = this.cached;
    let revision: number;
    try {
      revision = await this.store.write(changes);
    } catch (e) {
      this.invalidate();
      throw e;
    }
    // A check started before this write would report the old revision.
    this.check = null;
    if (before && this.cached === before && revision === before.revision + 1)
      this.cached = { revision, snapshot: applyChangeSet(before.snapshot, changes) };
    else if (!this.cached || this.cached.revision < revision) this.cached = null;
  }

  invalidate() {
    this.cached = null;
    this.check = null;
    this.reload = null;
  }

  /** Concurrent callers share one in-flight revision read. */
  private currentRevision(): Promise<number> {
    if (!this.check) {
      const check = this.store.readRevision();
      this.check = check;
      const clear = () => {
        if (this.check === check) this.check = null;
      };
      check.then(clear, clear);
    }
    return this.check;
  }
}
