import { afterEach, describe, expect, it, vi } from "vitest";
import { newId, withDeterministicIds } from "@/core/infrastructure/ids";
import { ApiClient } from "@/lib/api/client";
import { setup } from "./helpers";

describe("separate server instances agree on the demo data", () => {
  it("seeds the same user and company ids in two independent databases", () => {
    const a = setup().c.repos;
    const b = setup().c.repos;
    const ids = (r: typeof a) => ({
      users: r.get("users").findAll().map((u) => `${u.email}:${u.id}`),
      companies: r.get("companies").findAll().map((c) => `${c.slug}:${c.id}`),
    });
    expect(ids(a)).toEqual(ids(b));
  });

  it("only makes ids reproducible inside withDeterministicIds", () => {
    const run = () => withDeterministicIds("s", () => [newId("", "users"), newId("", "users"), newId("", "leaves")]);
    const first = run();
    expect(run()).toEqual(first);
    expect(new Set(first).size).toBe(3);
    expect(newId("", "users")).not.toBe(newId("", "users"));
  });
});

describe("ApiClient request sharing", () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubFetch = () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ data: [1] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    return fetch;
  };

  it("sends one request for identical concurrent reads", async () => {
    const fetch = stubFetch();
    const client = new ApiClient();
    await Promise.all([client.query("employees", "directory", [true]), client.query("employees", "directory", [true])]);
    expect(fetch).toHaveBeenCalledTimes(1);
    await client.query("employees", "directory", [false]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("goes back to the server after a command or when asked for a fresh session", async () => {
    const fetch = stubFetch();
    const client = new ApiClient();
    await client.query("leave", "balances");
    await client.command("leave", "apply", []);
    await client.query("leave", "balances");
    expect(fetch).toHaveBeenCalledTimes(3);
    await client.session();
    await client.session(true);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it("does not share a failed read", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ error: { code: "X", message: "boom" } }), { status: 500 }));
    vi.stubGlobal("fetch", fetch);
    const client = new ApiClient();
    await expect(client.query("a", "b")).rejects.toThrow("boom");
    await expect(client.query("a", "b")).rejects.toThrow("boom");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
