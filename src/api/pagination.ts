import { z } from "zod";

/**
 * Pagination shared by the server and the browser.
 *
 * Any list query can be paged by adding search params to its GET request:
 *
 *   GET /api/v1/employees/directory?args=[true]&page=2&pageSize=20&q=ria
 *       &filter={"departmentId":"d1","status":["active","probation"]}
 *       &sort=name:asc
 *
 * The response is then a `Page<T>` instead of the full array. Searching and
 * filtering run on the serialized items (secrets already stripped), after the
 * service applied its own authorization and tenant scoping.
 */

export const DEFAULT_PAGE_SIZE = 10;
export const MAX_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const;

type Primitive = string | number | boolean | null;
/** Equality (`value`), membership (`[a, b]`) or exclusion (`{ not: value | [a, b] }`). */
export type FilterValue = Primitive | Primitive[] | { not: Primitive | Primitive[] };

export interface PageRequest {
  /** 1-based page number. Pages past the end resolve to the last page. */
  page?: number;
  pageSize?: number;
  /** Case-insensitive text search. */
  q?: string;
  /** Fields `q` searches; default: every top-level text/number field except ids. */
  searchIn?: string[];
  /** Top-level field filters, all of which must match. */
  filter?: Record<string, FilterValue>;
  sort?: { field: string; dir?: "asc" | "desc" };
}

export interface Page<T> {
  items: T[];
  /** Matching items across all pages. */
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/* ------------------------------------------------------------------ */
/* Wire format                                                         */
/* ------------------------------------------------------------------ */

const PARAMS = ["page", "pageSize", "q", "searchIn", "filter", "sort"] as const;

const primitive = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const filterValue = z.union([primitive, z.array(primitive), z.object({ not: z.union([primitive, z.array(primitive)]) }).strict()]);

const pageRequestSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  q: z.string().max(200).optional(),
  searchIn: z.array(z.string().min(1)).max(20).optional(),
  filter: z.record(z.string(), filterValue).optional(),
  sort: z.object({ field: z.string().min(1), dir: z.enum(["asc", "desc"]).optional() }).optional(),
});

export class PageRequestError extends Error {}

/** Serializes a page request as URL search params (empty values omitted). */
export function toSearchParams(req: PageRequest): URLSearchParams {
  const p = new URLSearchParams();
  if (req.page !== undefined) p.set("page", String(req.page));
  if (req.pageSize !== undefined) p.set("pageSize", String(req.pageSize));
  if (req.q?.trim()) p.set("q", req.q.trim());
  if (req.searchIn?.length) p.set("searchIn", req.searchIn.join(","));
  if (req.filter && Object.keys(req.filter).length) p.set("filter", JSON.stringify(req.filter));
  if (req.sort) p.set("sort", `${req.sort.field}:${req.sort.dir ?? "asc"}`);
  return p;
}

/**
 * Reads a page request from URL search params; undefined when the request
 * carries no pagination params (the endpoint then returns the full list).
 * Throws PageRequestError on malformed values.
 */
export function parsePageRequest(params: URLSearchParams): PageRequest | undefined {
  if (!PARAMS.some((k) => params.has(k))) return undefined;
  const raw: Record<string, unknown> = {};
  const page = params.get("page");
  const pageSize = params.get("pageSize");
  const q = params.get("q");
  const searchIn = params.get("searchIn");
  const filter = params.get("filter");
  const sort = params.get("sort");
  if (page !== null) raw.page = page;
  if (pageSize !== null) raw.pageSize = pageSize;
  if (q !== null) raw.q = q;
  if (searchIn) raw.searchIn = searchIn.split(",").map((s) => s.trim()).filter(Boolean);
  if (filter) {
    try {
      raw.filter = JSON.parse(filter);
    } catch {
      throw new PageRequestError("`filter` must be a JSON object");
    }
  }
  if (sort) {
    const [field, dir = "asc"] = sort.split(":");
    raw.sort = { field, dir };
  }
  const parsed = pageRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PageRequestError(`Invalid pagination parameter \`${issue.path.join(".") || "request"}\`: ${issue.message}`);
  }
  return parsed.data;
}

/* ------------------------------------------------------------------ */
/* Paging                                                              */
/* ------------------------------------------------------------------ */

const isIdKey = (k: string) => k === "id" || /Id$/.test(k) || /Ids$/.test(k);

function field(item: unknown, key: string): unknown {
  return item !== null && typeof item === "object" && Object.hasOwn(item, key) ? (item as Record<string, unknown>)[key] : undefined;
}

function equals(actual: unknown, expected: Primitive): boolean {
  if (expected === null) return actual === null || actual === undefined;
  return actual === expected;
}

function matchesFilter(actual: unknown, rule: FilterValue): boolean {
  if (rule !== null && typeof rule === "object" && !Array.isArray(rule)) return !matchesFilter(actual, rule.not);
  const values = Array.isArray(rule) ? rule : [rule];
  return values.some((v) => equals(actual, v));
}

function matchesSearch(item: unknown, needle: string, searchIn?: string[]): boolean {
  if (item === null || typeof item !== "object") return String(item).toLowerCase().includes(needle);
  const keys = searchIn ?? Object.keys(item).filter((k) => !isIdKey(k));
  return keys.some((k) => {
    const v = field(item, k);
    return (typeof v === "string" || typeof v === "number") && String(v).toLowerCase().includes(needle);
  });
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return 1;
  if (b === undefined || b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/** Filters, searches, sorts and slices `items` (stable; keeps the source order unless sorted). */
export function paginate<T>(items: readonly T[], req: PageRequest = {}): Page<T> {
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(req.pageSize ?? DEFAULT_PAGE_SIZE)));
  let list = [...items];
  if (req.filter) {
    const rules = Object.entries(req.filter);
    list = list.filter((item) => rules.every(([k, rule]) => matchesFilter(field(item, k), rule)));
  }
  const needle = req.q?.trim().toLowerCase();
  if (needle) list = list.filter((item) => matchesSearch(item, needle, req.searchIn));
  if (req.sort) {
    const { field: key, dir = "asc" } = req.sort;
    const sign = dir === "desc" ? -1 : 1;
    list = list.map((item, i) => ({ item, i })).sort((x, y) => sign * compare(field(x.item, key), field(y.item, key)) || x.i - y.i).map((x) => x.item);
  }
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.trunc(req.page ?? 1)));
  const start = (page - 1) * pageSize;
  return { items: list.slice(start, start + pageSize), total, page, pageSize, totalPages };
}

/**
 * Page numbers to show around `current`, with "ellipsis" for gaps, e.g.
 * 1 … 4 5 6 … 12. Always includes the first and last page.
 */
export function pageWindow(current: number, totalPages: number, siblings = 1): (number | "ellipsis")[] {
  const total = Math.max(1, totalPages);
  // first + last + current + siblings on both sides + two ellipses
  if (total <= 5 + siblings * 2) return Array.from({ length: total }, (_, i) => i + 1);
  const from = Math.max(2, current - siblings);
  const to = Math.min(total - 1, current + siblings);
  const out: (number | "ellipsis")[] = [1];
  if (from > 2) out.push("ellipsis");
  for (let n = from; n <= to; n++) out.push(n);
  if (to < total - 1) out.push("ellipsis");
  out.push(total);
  return out;
}
