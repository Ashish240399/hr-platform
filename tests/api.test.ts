import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { API_CONTRACT } from "@/api/contract";
import { createContainer } from "@/core/container";
import { DEMO_PASSWORD } from "@/core/seed/seed";
import { ApiApplication } from "@/server/api-application";
import { JsonFileDriver } from "@/server/db/json-file-driver";
import { MemoryDriver } from "@/server/db/memory-driver";
import { UnitOfWork } from "@/server/db/unit-of-work";

const BASE = "http://localhost:4000/api/v1";

/** Minimal browser: keeps the session cookie between calls. */
class TestClient {
  cookie = "";
  constructor(private readonly app: ApiApplication) {}

  async call(method: "GET" | "POST", route: string, args: unknown[] = [], headers: Record<string, string> = {}) {
    const url = method === "GET" && args.length ? `${BASE}/${route}?args=${encodeURIComponent(JSON.stringify(args))}` : `${BASE}/${route}`;
    const res = await this.app.handle(
      new Request(url, {
        method,
        headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(method === "POST" ? { "content-type": "application/json" } : {}), ...headers },
        body: method === "POST" ? JSON.stringify({ args }) : undefined,
      }),
    );
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    return { status: res.status, body: (await res.json()) as { data?: any; error?: { code: string; message: string } } };
  }
  get(route: string, ...args: unknown[]) {
    return this.call("GET", route, args);
  }
  post(route: string, ...args: unknown[]) {
    return this.call("POST", route, args);
  }
  login(email: string) {
    return this.post("auth/login", email, DEMO_PASSWORD);
  }
}

describe("HTTP API", () => {
  let app: ApiApplication;
  let client: TestClient;

  beforeEach(() => {
    app = new ApiApplication(new MemoryDriver());
    client = new TestClient(app);
  });

  it("lists every contract endpoint at /api/v1", async () => {
    const { status, body } = await client.get("");
    expect(status).toBe(200);
    const paths = body.data.endpoints.map((e: { method: string; path: string }) => `${e.method} ${e.path}`);
    expect(paths).toContain("GET /api/v1/session");
    expect(paths).toContain("POST /api/v1/leave/apply");
    expect(paths).toContain("GET /api/v1/leave/balances");
    const total = Object.values(API_CONTRACT).reduce((n, s) => n + s.queries.length + s.commands.length, 0);
    // + session, files (3), exports (1), public (2), system (5)
    expect(paths.length).toBe(total + 12);
  });

  it("signs in with an HTTP-only cookie and returns the session without passwords", async () => {
    const anon = await client.get("session");
    expect(anon.body.data.user).toBeUndefined();

    const login = await client.login("hr@acme.test");
    expect(login.status).toBe(200);
    expect(login.body.data.email).toBe("hr@acme.test");
    expect(login.body.data.password).toBeUndefined();
    expect(client.cookie).toMatch(/^peoplix_session=/);

    const session = await client.get("session");
    expect(session.body.data.user.role).toBe("hr_admin");
    expect(session.body.data.company.name).toBeTruthy();
    expect(session.body.data.accessible).toContain("payroll");
    expect(JSON.stringify(session.body)).not.toContain(DEMO_PASSWORD);
  });

  it("rejects a tampered session cookie and clears it", async () => {
    await client.login("employee@acme.test");
    const [name, value] = client.cookie.split("=");
    const [payload, mac] = value.split(".");
    const forged = Buffer.from(JSON.stringify({ userId: "someone-else" })).toString("base64url");
    client.cookie = `${name}=${forged}.${mac}`;
    expect(payload).not.toBe(forged);
    const res = await client.get("leave/balances");
    expect(res.status).toBe(401);
  });

  it("maps domain errors to HTTP status codes", async () => {
    expect((await client.get("leave/balances")).status).toBe(401);
    expect((await client.post("auth/login", "hr@acme.test", "wrong")).status).toBe(401);

    await client.login("employee@acme.test");
    const forbidden = await client.get("audit/entries");
    expect(forbidden.status).toBe(403);
    const invalid = await client.post("leave/apply", { leaveTypeId: "", from: "x", to: "y", reason: "" });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error?.code).toBe("VALIDATION");
  });

  it("enforces GET for queries, POST for commands, and unknown endpoints", async () => {
    await client.login("hr@acme.test");
    expect((await client.call("POST", "leave/balances")).status).toBe(405);
    expect((await client.call("GET", "leave/apply")).status).toBe(405);
    expect((await client.get("leave/nope")).status).toBe(404);
    expect((await client.get("ctx/session")).status).toBe(404);
    // Internal service methods not in the contract are not reachable.
    expect((await client.get("employees/guard")).status).toBe(404);
  });

  it("blocks cross-origin and non-JSON commands", async () => {
    await client.login("hr@acme.test");
    const crossSite = await client.call("POST", "auth/logout", [], { origin: "https://evil.example" });
    expect(crossSite.status).toBe(403);
    const res = await app.handle(new Request(`${BASE}/auth/logout`, { method: "POST", headers: { cookie: client.cookie, "content-type": "text/plain" }, body: "{}" }));
    expect(res.status).toBe(415);
  });

  it("persists a workflow across requests: apply → approve → balance", async () => {
    await client.login("employee@acme.test");
    const before = await client.get("leave/balances");
    const casual = before.body.data.find((b: any) => b.type.paid && b.available >= 2);
    const from = nextWeekday(20);
    const applied = await client.post("leave/apply", { leaveTypeId: casual.type.id, from, to: from, reason: "Family function" });
    expect(applied.status).toBe(200);
    expect(applied.body.data.status).toBe("pending");

    const manager = new TestClient(app);
    await manager.login("manager@acme.test");
    const reviewed = await manager.post("leave/review", applied.body.data.id, true);
    expect(reviewed.body.data.status).toBe("approved");

    const after = await client.get("leave/balances");
    const now = after.body.data.find((b: any) => b.type.id === casual.type.id);
    expect(now.used).toBe(casual.used + applied.body.data.days);
  });

  it("commits nothing when a command fails halfway", async () => {
    const driver = new MemoryDriver();
    const api = new ApiApplication(driver);
    const c = new TestClient(api);
    await c.login("hr@acme.test");
    const before = JSON.stringify(await driver.load());
    const res = await c.post("organization/saveDepartment", { name: "", code: "" });
    expect(res.status).toBe(400);
    expect(JSON.stringify(await driver.load())).toBe(before);
  });

  it("logs out by clearing the cookie", async () => {
    await client.login("hr@acme.test");
    await client.post("auth/logout");
    expect(client.cookie).toBe("");
    expect((await client.get("session")).body.data.user).toBeUndefined();
  });

  it("lets a user replace a temporary password only while flagged", async () => {
    await client.login("hr@acme.test");
    const created = await client.post("employees/create", { name: "New Joiner", email: "new.joiner@acme.test", role: "employee", joiningDate: "2026-11-01" });
    expect(created.status).toBe(200);
    const fresh = new TestClient(app);
    await fresh.post("auth/login", "new.joiner@acme.test", created.body.data.temporaryPassword);
    expect((await fresh.get("session")).body.data.user.mustChangePassword).toBe(true);
    expect((await fresh.post("auth/setInitialPassword", "a-new-secret")).status).toBe(200);
    expect((await fresh.post("auth/setInitialPassword", "another-one")).status).toBe(403);
    expect((await new TestClient(app).post("auth/login", "new.joiner@acme.test", "a-new-secret")).status).toBe(200);
  });
});

describe("UnitOfWork", () => {
  it("reports only the documents that changed", async () => {
    const driver = new MemoryDriver();
    const seed = new UnitOfWork(await driver.load());
    createContainer("memory", { store: seed });
    await driver.apply(seed.changes());

    const uow = new UnitOfWork(await driver.load());
    const c = createContainer("memory", { store: uow });
    c.auth.login("hr@acme.test", DEMO_PASSWORD);
    const dept = c.organization.saveDepartment({ name: "Research", code: "RND" });
    const changes = uow.changes();
    expect(changes.collections.departments.upserts.map((d) => d.id)).toEqual([dept.id]);
    expect(changes.collections.departments.deletes).toEqual([]);
    expect(Object.keys(changes.collections)).not.toContain("users");
  });
});

describe("JsonFileDriver", () => {
  const dirs: string[] = [];
  afterAll(async () => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

  it("survives a restart", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "peoplix-"));
    dirs.push(dir);
    const file = path.join(dir, "db.json");

    const first = new TestClient(new ApiApplication(new JsonFileDriver(file)));
    await first.login("hr@acme.test");
    await first.post("organization/saveDepartment", { name: "Persisted Dept", code: "PST" });

    const second = new TestClient(new ApiApplication(new JsonFileDriver(file)));
    second.cookie = first.cookie;
    const depts = await second.get("organization/departments");
    expect(depts.body.data.map((d: { name: string }) => d.name)).toContain("Persisted Dept");
  });
});

function nextWeekday(daysAhead: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}
