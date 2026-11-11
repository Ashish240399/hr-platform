import type { BaseEntity } from "@/core/domain/types";
import type { KeyValueStore } from "@/core/infrastructure/kv-store";
import type { ChangeSet, DatabaseSnapshot } from "./database-driver";

const COLLECTION_PREFIX = "db:";

/**
 * Unit of Work: loads a database snapshot into a key-value store the domain
 * repositories already understand, lets the (synchronous) services run
 * against it, then computes exactly which documents changed. Nothing is
 * written unless `changes()` is applied, so a request that throws halfway
 * leaves the database untouched.
 */
export class UnitOfWork implements KeyValueStore {
  private readonly values = new Map<string, string>();
  private readonly original = new Map<string, string>();

  constructor(snapshot: DatabaseSnapshot) {
    for (const [name, docs] of Object.entries(snapshot.collections)) this.seed(COLLECTION_PREFIX + name, JSON.stringify(docs));
    for (const [key, value] of Object.entries(snapshot.meta)) this.seed(key, value);
  }

  private seed(key: string, value: string) {
    this.values.set(key, value);
    this.original.set(key, value);
  }

  /* KeyValueStore ------------------------------------------------------ */

  get(key: string) {
    return this.values.get(key) ?? null;
  }
  set(key: string, value: string) {
    this.values.set(key, value);
  }
  remove(key: string) {
    this.values.delete(key);
  }
  keys(prefix: string) {
    return [...this.values.keys()].filter((k) => k.startsWith(prefix));
  }

  /* Change tracking ---------------------------------------------------- */

  changes(): ChangeSet {
    const out: ChangeSet = { collections: {}, meta: { set: {}, remove: [] } };
    const touched = new Set([...this.values.keys(), ...this.original.keys()]);
    for (const key of touched) {
      const before = this.original.get(key);
      const after = this.values.get(key);
      if (before === after) continue;
      if (key.startsWith(COLLECTION_PREFIX)) {
        const diff = diffCollection(parse(before), parse(after));
        if (diff.upserts.length || diff.deletes.length) out.collections[key.slice(COLLECTION_PREFIX.length)] = diff;
      } else if (after === undefined) out.meta.remove.push(key);
      else out.meta.set[key] = after;
    }
    return out;
  }
}

function parse(raw: string | undefined): BaseEntity[] {
  return raw ? (JSON.parse(raw) as BaseEntity[]) : [];
}

function diffCollection(before: BaseEntity[], after: BaseEntity[]) {
  const prev = new Map(before.map((d) => [d.id, JSON.stringify(d)]));
  const nextIds = new Set(after.map((d) => d.id));
  return {
    upserts: after.filter((d) => prev.get(d.id) !== JSON.stringify(d)),
    deletes: before.filter((d) => !nextIds.has(d.id)).map((d) => d.id),
  };
}
