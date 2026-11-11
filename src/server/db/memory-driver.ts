import { SnapshotDriver, type DatabaseSnapshot } from "./database-driver";

/** Process-memory database. Used by tests; data is lost on restart. */
export class MemoryDriver extends SnapshotDriver {
  readonly name = "memory";

  protected async read(): Promise<DatabaseSnapshot> {
    return { collections: {}, meta: {} };
  }

  protected async write(): Promise<void> {
    // Nothing to persist: the snapshot held by the base class is the database.
  }
}
