import { describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "@/core/seed/seed";
import { ApiApplication } from "@/server/api-application";
import type { ChangeSet, DatabaseSnapshot } from "@/server/db/database-driver";
import { MemoryDriver } from "@/server/db/memory-driver";

const BASE = "http://localhost:4000/api/v1";

/** Memory driver whose loads take a while and which records how many overlap. */
class SlowDriver extends MemoryDriver {
  active = 0;
  maxActive = 0;
  applies = 0;
  override async load(): Promise<DatabaseSnapshot> {
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    await new Promise((r) => setTimeout(r, 20));
    try {
      return await super.load();
    } finally {
      this.active--;
    }
  }
  override async apply(changes: ChangeSet) {
    this.applies++;
    return super.apply(changes);
  }
}

const get = (app: ApiApplication, route: string, cookie = "") =>
  app.handle(new Request(`${BASE}/${route}`, { headers: cookie ? { cookie } : {} }));

describe("API read concurrency", () => {
  it("commits the first-run seed made by a read, then serves reads in parallel", async () => {
    const driver = new SlowDriver();
    const app = new ApiApplication(driver);

    // Empty database: the first read seeds the demo data, which must be committed.
    expect((await get(app, "system/health")).status).toBe(200);
    expect(driver.applies).toBe(1);

    const login = await app.handle(
      new Request(`${BASE}/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ args: ["hr@acme.test", DEMO_PASSWORD] }),
      }),
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];

    driver.maxActive = 0;
    const applies = driver.applies;
    const results = await Promise.all(
      ["employees/directory", "leave/balances", "workspace/notifications", "session", "leave/holidays"].map((r) => get(app, r, cookie)),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(driver.maxActive).toBeGreaterThan(1);
    expect(driver.applies).toBe(applies);
  });
});
