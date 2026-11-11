import { describe, expect, it } from "vitest";
import { applyChangeSet, type ChangeSet, type DatabaseSnapshot } from "@/server/db/database-driver";
import { RevisionCache, type RevisionedStore } from "@/server/db/revision-cache";

/** A shared "database" that several caches (server instances) talk to, counting full reads. */
class FakeDb {
  revision = 0;
  snapshot: DatabaseSnapshot = { collections: { users: [{ id: "u1", name: "A" } as never] }, meta: {} };
  fullReads = 0;
  revisionReads = 0;

  instance(): RevisionedStore {
    return {
      readRevision: async () => {
        this.revisionReads++;
        return this.revision;
      },
      readAll: async () => {
        this.fullReads++;
        return structuredClone(this.snapshot);
      },
      write: async (changes) => {
        this.snapshot = applyChangeSet(this.snapshot, changes);
        return ++this.revision;
      },
    };
  }
}

const rename = (id: string, name: string): ChangeSet => ({
  collections: { users: { upserts: [{ id, name } as never], deletes: [] } },
  meta: { set: {}, remove: [] },
});
const names = (s: DatabaseSnapshot) => s.collections.users.map((u) => (u as unknown as { name: string }).name);

describe("RevisionCache", () => {
  it("reads every collection once, then only the revision while nothing changes", async () => {
    const db = new FakeDb();
    const cache = new RevisionCache(db.instance());
    await cache.load();
    await cache.load();
    await cache.load();
    expect(db.fullReads).toBe(1);
    expect(db.revisionReads).toBe(3);
  });

  it("shares one revision check and one reload between concurrent requests", async () => {
    const db = new FakeDb();
    const cache = new RevisionCache(db.instance());
    await Promise.all(Array.from({ length: 16 }, () => cache.load()));
    expect(db.fullReads).toBe(1);
    expect(db.revisionReads).toBe(1);
  });

  it("patches its own snapshot after a write instead of reloading", async () => {
    const db = new FakeDb();
    const cache = new RevisionCache(db.instance());
    await cache.load();
    await cache.apply(rename("u1", "B"));
    expect(names(await cache.load())).toEqual(["B"]);
    expect(db.fullReads).toBe(1);
  });

  it("reloads when another instance wrote", async () => {
    const db = new FakeDb();
    const a = new RevisionCache(db.instance());
    const b = new RevisionCache(db.instance());
    await a.load();
    await b.load();
    await b.apply(rename("u1", "from-b"));
    expect(names(await a.load())).toEqual(["from-b"]);
    expect(db.fullReads).toBe(3);
  });

  it("reloads after its own write when another instance wrote in between", async () => {
    const db = new FakeDb();
    const a = new RevisionCache(db.instance());
    const b = new RevisionCache(db.instance());
    await a.load();
    await b.load();
    await b.apply(rename("u1", "from-b"));
    await a.apply({ collections: { users: { upserts: [{ id: "u2", name: "from-a" } as never], deletes: [] } }, meta: { set: {}, remove: [] } });
    expect(names(await a.load()).sort()).toEqual(["from-a", "from-b"]);
  });

  it("drops the cache when a write fails", async () => {
    const db = new FakeDb();
    const store = db.instance();
    const cache = new RevisionCache({ ...store, write: async () => Promise.reject(new Error("down")) });
    await cache.load();
    await expect(cache.apply(rename("u1", "X"))).rejects.toThrow("down");
    await cache.load();
    expect(db.fullReads).toBe(2);
  });
});
