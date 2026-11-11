import type { AnyBulkWriteOperation, Db, MongoClient } from "mongodb";
import type { BaseEntity } from "@/core/domain/types";
import type { ChangeSet, DatabaseDriver, DatabaseSnapshot } from "./database-driver";
import { RevisionCache } from "./revision-cache";

const META_COLLECTION = "_meta";
/** Document in `_meta` holding the database revision (see RevisionCache); not a meta value. */
const REVISION_ID = "__revision";

type StoredDoc = Omit<BaseEntity, "id"> & { _id: string; [key: string]: unknown };
type MetaDoc = { _id: string; value: string };
type RevisionDoc = { _id: string; n: number };

/**
 * MongoDB backend. Every domain collection maps to a Mongo collection of the
 * same name and the entity `id` is stored as `_id`. Meta values (seed
 * version) live in `_meta`. Each request's changes are written with one
 * ordered bulkWrite per collection.
 *
 * Reads go through a RevisionCache: a request normally costs one tiny
 * revision lookup instead of reading every collection.
 */
export class MongoDriver implements DatabaseDriver {
  readonly name = "mongodb";
  private client: Promise<MongoClient> | null = null;
  private readonly cache = new RevisionCache({
    readRevision: () => this.readRevision(),
    readAll: () => this.readAll(),
    write: (changes) => this.write(changes),
  });

  constructor(private readonly uri: string, private readonly dbName?: string) {}

  load(): Promise<DatabaseSnapshot> {
    return this.cache.load();
  }

  apply(changes: ChangeSet): Promise<void> {
    return this.cache.apply(changes);
  }

  private async readRevision(): Promise<number> {
    const db = await this.db();
    const doc = await db.collection<RevisionDoc>(META_COLLECTION).findOne({ _id: REVISION_ID });
    return doc?.n ?? 0;
  }

  private async db(): Promise<Db> {
    if (!this.client) {
      this.client = import("mongodb").then(({ MongoClient }) => new MongoClient(this.uri).connect());
      this.client.catch(() => (this.client = null));
    }
    return (await this.client).db(this.dbName);
  }

  private async readAll(): Promise<DatabaseSnapshot> {
    const db = await this.db();
    const names = (await db.listCollections({}, { nameOnly: true }).toArray())
      .map((c) => c.name)
      .filter((n) => n !== META_COLLECTION && !n.startsWith("system."));
    const collections: DatabaseSnapshot["collections"] = {};
    await Promise.all(
      names.map(async (name) => {
        const docs = await db.collection<StoredDoc>(name).find({}).toArray();
        collections[name] = docs.map(({ _id, ...rest }) => ({ ...rest, id: _id }) as BaseEntity);
      }),
    );
    const meta: Record<string, string> = {};
    for (const m of await db.collection<MetaDoc>(META_COLLECTION).find({ _id: { $ne: REVISION_ID } }).toArray()) meta[m._id] = m.value;
    return { collections, meta };
  }

  /** Writes the changes, then bumps the revision; returns the new revision. */
  private async write(changes: ChangeSet): Promise<number> {
    const db = await this.db();
    await Promise.all(
      Object.entries(changes.collections).map(async ([name, { upserts, deletes }]) => {
        const ops: AnyBulkWriteOperation<StoredDoc>[] = [];
        if (deletes.length) ops.push({ deleteMany: { filter: { _id: { $in: deletes } } } });
        for (const { id, ...rest } of upserts)
          ops.push({ replaceOne: { filter: { _id: id }, replacement: rest as StoredDoc, upsert: true } });
        if (ops.length) await db.collection<StoredDoc>(name).bulkWrite(ops, { ordered: true });
      }),
    );
    const metaOps: AnyBulkWriteOperation<MetaDoc>[] = [
      ...Object.entries(changes.meta.set).map(([k, value]) => ({
        replaceOne: { filter: { _id: k }, replacement: { value }, upsert: true },
      })),
      ...changes.meta.remove.map((k) => ({ deleteOne: { filter: { _id: k } } })),
    ];
    if (metaOps.length) await db.collection<MetaDoc>(META_COLLECTION).bulkWrite(metaOps);
    const rev = await db
      .collection<RevisionDoc>(META_COLLECTION)
      .findOneAndUpdate({ _id: REVISION_ID }, { $inc: { n: 1 } }, { upsert: true, returnDocument: "after" });
    return rev?.n ?? 0;
  }

  async close(): Promise<void> {
    this.cache.invalidate();
    const c = this.client;
    this.client = null;
    if (c) await (await c).close();
  }
}
