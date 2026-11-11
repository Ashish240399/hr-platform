import type { BaseEntity, CollectionName, Collections } from "../domain/types";
import { notFound } from "../domain/errors";
import { newId, nowIso } from "../infrastructure/ids";
import type { KeyValueStore } from "../infrastructure/kv-store";
import { applyQuery, matches, type IRepository, type NewEntity, type Query, type Where } from "./repository";

/** Stores a whole collection as one JSON document in a key-value store. */
export class KeyValueRepository<T extends BaseEntity> implements IRepository<T> {
  private cache: T[] | null = null;

  constructor(private readonly store: KeyValueStore, private readonly collection: string) {}

  private load(): T[] {
    if (this.cache) return this.cache;
    const raw = this.store.get(`db:${this.collection}`);
    this.cache = raw ? (JSON.parse(raw) as T[]) : [];
    return this.cache;
  }

  private save(items: T[]) {
    this.cache = items;
    this.store.set(`db:${this.collection}`, JSON.stringify(items));
  }

  invalidate() {
    this.cache = null;
  }

  findAll(query?: Query<T>): T[] {
    return applyQuery(this.load(), query);
  }
  findById(id: string) {
    return this.load().find((i) => i.id === id);
  }
  findOne(where: Where<T>) {
    return this.load().find((i) => matches(i, where));
  }
  count(where?: Where<T>) {
    return this.load().filter((i) => matches(i, where)).length;
  }
  create(data: NewEntity<T>): T {
    return this.createMany([data])[0];
  }
  createMany(data: NewEntity<T>[]): T[] {
    const now = nowIso();
    const created = data.map((d) => ({ ...d, id: d.id ?? newId("", this.collection), createdAt: now, updatedAt: now }) as T);
    this.save([...this.load(), ...created]);
    return created;
  }
  update(id: string, patch: Partial<T>): T {
    const items = this.load();
    const idx = items.findIndex((i) => i.id === id);
    if (idx < 0) throw notFound(this.collection);
    const next = { ...items[idx], ...patch, id, updatedAt: nowIso() } as T;
    const copy = [...items];
    copy[idx] = next;
    this.save(copy);
    return next;
  }
  updateIf(id: string, expected: Where<T>, patch: Partial<T>) {
    const current = this.findById(id);
    if (!current || !matches(current, expected)) return undefined;
    return this.update(id, patch);
  }
  upsertBy(where: Where<T>, data: NewEntity<T>): T {
    const existing = this.findOne(where);
    if (existing) return this.update(existing.id, data as Partial<T>);
    return this.create(data);
  }
  delete(id: string) {
    this.save(this.load().filter((i) => i.id !== id));
  }
  deleteWhere(where: Where<T>) {
    const items = this.load();
    const keep = items.filter((i) => !matches(i, where));
    this.save(keep);
    return items.length - keep.length;
  }
}

export interface RepositoryFactory {
  get<K extends CollectionName>(name: K): IRepository<Collections[K]>;
}

export class KeyValueRepositoryFactory implements RepositoryFactory {
  private repos = new Map<string, KeyValueRepository<BaseEntity>>();
  constructor(private readonly store: KeyValueStore) {}

  get<K extends CollectionName>(name: K): IRepository<Collections[K]> {
    let repo = this.repos.get(name);
    if (!repo) {
      repo = new KeyValueRepository<BaseEntity>(this.store, name);
      this.repos.set(name, repo);
    }
    return repo as unknown as IRepository<Collections[K]>;
  }

  /** Drop caches, e.g. when another tab changed storage. */
  invalidateAll() {
    for (const r of this.repos.values()) r.invalidate();
  }
}
