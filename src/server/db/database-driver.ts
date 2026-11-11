import type { BaseEntity } from "@/core/domain/types";

/** Full state of the database: every collection plus small meta values (e.g. seed version). */
export interface DatabaseSnapshot {
  collections: Record<string, BaseEntity[]>;
  meta: Record<string, string>;
}

/** Document-level changes produced by one unit of work. */
export interface CollectionChanges {
  upserts: BaseEntity[];
  deletes: string[];
}

export interface ChangeSet {
  collections: Record<string, CollectionChanges>;
  meta: { set: Record<string, string>; remove: string[] };
}

export function isEmptyChangeSet(c: ChangeSet): boolean {
  return Object.keys(c.collections).length === 0 && Object.keys(c.meta.set).length === 0 && c.meta.remove.length === 0;
}

/**
 * Storage backend contract. Implementations: JSON file (default for local
 * development), in-memory (tests) and MongoDB (set MONGODB_URI).
 * Adding another database means implementing these three methods.
 */
export interface DatabaseDriver {
  readonly name: string;
  /** Loads the current state. */
  load(): Promise<DatabaseSnapshot>;
  /** Persists the changes of one request. */
  apply(changes: ChangeSet): Promise<void>;
  /** Releases connections (used by tests and graceful shutdown). */
  close(): Promise<void>;
}

/** Returns a new snapshot with `changes` applied; `snap` is left untouched. */
export function applyChangeSet(snap: DatabaseSnapshot, changes: ChangeSet): DatabaseSnapshot {
  const next: DatabaseSnapshot = { collections: { ...snap.collections }, meta: { ...snap.meta } };
  for (const [name, { upserts, deletes }] of Object.entries(changes.collections)) {
    const byId = new Map((next.collections[name] ?? []).map((d) => [d.id, d]));
    for (const id of deletes) byId.delete(id);
    for (const doc of upserts) byId.set(doc.id, doc);
    next.collections[name] = [...byId.values()];
  }
  for (const [k, v] of Object.entries(changes.meta.set)) next.meta[k] = v;
  for (const k of changes.meta.remove) delete next.meta[k];
  return next;
}

/** Shared behaviour for drivers that keep the whole snapshot in memory. */
export abstract class SnapshotDriver implements DatabaseDriver {
  abstract readonly name: string;
  protected snapshot: DatabaseSnapshot | null = null;

  protected abstract read(): Promise<DatabaseSnapshot>;
  protected abstract write(snapshot: DatabaseSnapshot): Promise<void>;

  async load(): Promise<DatabaseSnapshot> {
    this.snapshot ??= await this.read();
    return this.snapshot;
  }

  async apply(changes: ChangeSet): Promise<void> {
    const next = applyChangeSet(await this.load(), changes);
    await this.write(next);
    this.snapshot = next;
  }

  async close(): Promise<void> {
    this.snapshot = null;
  }
}
