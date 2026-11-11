import { beforeEach, describe, expect, it } from "vitest";
import { PageRequestError, pageWindow, paginate, parsePageRequest, toSearchParams } from "@/api/pagination";
import { DEMO_PASSWORD } from "@/core/seed/seed";
import { ApiApplication } from "@/server/api-application";
import { MemoryDriver } from "@/server/db/memory-driver";

const rows = Array.from({ length: 23 }, (_, i) => ({ id: `r${i + 1}`, name: `Person ${i + 1}`, team: i % 2 ? "odd" : "even", ownerId: `u${i % 3}` }));

describe("paginate", () => {
  it("slices pages and reports totals", () => {
    const p = paginate(rows, { page: 2, pageSize: 10 });
    expect(p.items.map((r) => r.id)).toEqual(rows.slice(10, 20).map((r) => r.id));
    expect(p).toMatchObject({ total: 23, page: 2, pageSize: 10, totalPages: 3 });
  });

  it("clamps a page past the end to the last page, and empty lists to page 1", () => {
    expect(paginate(rows, { page: 9, pageSize: 10 })).toMatchObject({ page: 3, items: rows.slice(20) });
    expect(paginate([], { page: 4 })).toMatchObject({ page: 1, totalPages: 1, total: 0, items: [] });
  });

  it("filters by equality, membership and exclusion", () => {
    expect(paginate(rows, { filter: { team: "odd" }, pageSize: 100 }).total).toBe(11);
    expect(paginate(rows, { filter: { ownerId: ["u0", "u1"] }, pageSize: 100 }).total).toBe(16);
    expect(paginate(rows, { filter: { ownerId: { not: "u0" } }, pageSize: 100 }).total).toBe(15);
    expect(paginate(rows, { filter: { missing: null }, pageSize: 100 }).total).toBe(23);
  });

  it("searches text fields case-insensitively, skipping ids unless asked", () => {
    expect(paginate(rows, { q: "PERSON 2" }).items.map((r) => r.name)).toEqual(["Person 2", "Person 20", "Person 21", "Person 22", "Person 23"]);
    expect(paginate(rows, { q: "u1" }).total).toBe(0);
    expect(paginate(rows, { q: "u1", searchIn: ["ownerId"], pageSize: 100 }).total).toBe(8);
  });

  it("sorts with a stable, numeric-aware order", () => {
    expect(paginate(rows, { sort: { field: "name", dir: "desc" }, pageSize: 3 }).items.map((r) => r.name)).toEqual(["Person 23", "Person 22", "Person 21"]);
  });
});

describe("page request wire format", () => {
  it("round-trips through search params", () => {
    const req = { page: 3, pageSize: 20, q: "ria", searchIn: ["name", "email"], filter: { status: ["active", "probation"] }, sort: { field: "name", dir: "desc" as const } };
    expect(parsePageRequest(toSearchParams(req))).toEqual(req);
  });

  it("is absent without pagination params and rejects bad values", () => {
    expect(parsePageRequest(new URLSearchParams("args=[1]"))).toBeUndefined();
    expect(() => parsePageRequest(new URLSearchParams("pageSize=1000"))).toThrow(PageRequestError);
    expect(() => parsePageRequest(new URLSearchParams("page=0"))).toThrow(PageRequestError);
    expect(() => parsePageRequest(new URLSearchParams("filter=nope"))).toThrow(PageRequestError);
  });
});

describe("pageWindow", () => {
  it("shows every page when there are few, ellipses otherwise", () => {
    expect(pageWindow(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(6, 12)).toEqual([1, "ellipsis", 5, 6, 7, "ellipsis", 12]);
    expect(pageWindow(1, 12)).toEqual([1, 2, "ellipsis", 12]);
    expect(pageWindow(12, 12)).toEqual([1, "ellipsis", 11, 12]);
  });
});

describe("paginated HTTP queries", () => {
  let app: ApiApplication;
  let cookie = "";
  const get = async (route: string, params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    const res = await app.handle(new Request(`http://localhost:4000/api/v1/${route}${qs ? `?${qs}` : ""}`, { headers: cookie ? { cookie } : {} }));
    return { status: res.status, body: (await res.json()) as { data?: any; error?: { code: string; message: string } } };
  };

  beforeEach(async () => {
    app = new ApiApplication(new MemoryDriver());
    const res = await app.handle(
      new Request("http://localhost:4000/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args: ["hr@acme.test", DEMO_PASSWORD] }) }),
    );
    cookie = res.headers.get("set-cookie")!.split(";")[0];
  });

  it("returns the full list without params, and one page with them", async () => {
    const all = (await get("employees/directory")).body.data as { id: string; name: string }[];
    expect(Array.isArray(all)).toBe(true);
    const { status, body } = await get("employees/directory", { page: "2", pageSize: "3" });
    expect(status).toBe(200);
    expect(body.data).toMatchObject({ total: all.length, page: 2, pageSize: 3, totalPages: Math.ceil(all.length / 3) });
    expect(body.data.items.map((u: { id: string }) => u.id)).toEqual(all.slice(3, 6).map((u) => u.id));
  });

  it("passes positional args and applies search and filters on the server", async () => {
    const someone = ((await get("employees/directory")).body.data as { name: string; departmentId?: string }[]).find((u) => u.departmentId)!;
    const byName = await get("employees/directory", { args: JSON.stringify([true]), q: someone.name, searchIn: "name" });
    expect(byName.body.data.items.map((u: { name: string }) => u.name)).toContain(someone.name);
    const byDept = await get("employees/directory", { filter: JSON.stringify({ departmentId: someone.departmentId }), pageSize: "100" });
    expect(byDept.body.data.items.every((u: { departmentId: string }) => u.departmentId === someone.departmentId)).toBe(true);
  });

  it("never searches stripped secrets", async () => {
    const { body } = await get("employees/directory", { q: "$", searchIn: "password" });
    expect(body.data.total).toBe(0);
  });

  it("rejects pagination on non-list queries and malformed params", async () => {
    expect((await get("employees/seats", { page: "1" })).status).toBe(400);
    expect((await get("employees/directory", { pageSize: "500" })).body.error?.code).toBe("BAD_REQUEST");
  });

  it("still requires a session", async () => {
    cookie = "";
    expect((await get("employees/directory", { page: "1" })).status).toBe(401);
  });
});
