import type { BaseEntity } from "../domain/types";

export type Where<T> = { [K in keyof T]?: T[K] | T[K][] };

export interface Query<T> {
  where?: Where<T>;
  orderBy?: { field: keyof T; direction?: "asc" | "desc" };
  limit?: number;
  offset?: number;
}

export type NewEntity<T extends BaseEntity> = Omit<T, "id" | "createdAt" | "updatedAt"> & { id?: string };

/**
 * Storage contract every driver implements (key-value, HTTP, MongoDB, SQL …).
 * Queries are equality filters only (an array value means IN) so they port
 * to any backend.
 */
export interface IRepository<T extends BaseEntity> {
  findAll(query?: Query<T>): T[];
  findById(id: string): T | undefined;
  findOne(where: Where<T>): T | undefined;
  count(where?: Where<T>): number;
  create(data: NewEntity<T>): T;
  createMany(data: NewEntity<T>[]): T[];
  update(id: string, patch: Partial<T>): T;
  /** Compare-and-set: applies the patch only if `expected` still matches. */
  updateIf(id: string, expected: Where<T>, patch: Partial<T>): T | undefined;
  upsertBy(where: Where<T>, data: NewEntity<T>): T;
  delete(id: string): void;
  deleteWhere(where: Where<T>): number;
}

export function matches<T>(item: T, where?: Where<T>): boolean {
  if (!where) return true;
  for (const key of Object.keys(where) as (keyof T)[]) {
    const expected = where[key];
    if (expected === undefined) continue;
    const actual = item[key];
    if (Array.isArray(expected)) {
      if (!(expected as unknown[]).includes(actual)) return false;
    } else if (actual !== expected) return false;
  }
  return true;
}

export function applyQuery<T>(items: T[], query?: Query<T>): T[] {
  let out = items.filter((i) => matches(i, query?.where));
  if (query?.orderBy) {
    const { field, direction = "asc" } = query.orderBy;
    const dir = direction === "asc" ? 1 : -1;
    out = [...out].sort((a, b) => {
      const av = a[field] as unknown as string | number;
      const bv = b[field] as unknown as string | number;
      if (av === bv) return 0;
      if (av === undefined) return 1;
      if (bv === undefined) return -1;
      return av > bv ? dir : -dir;
    });
  }
  const start = query?.offset ?? 0;
  return query?.limit !== undefined ? out.slice(start, start + query.limit) : out.slice(start);
}
