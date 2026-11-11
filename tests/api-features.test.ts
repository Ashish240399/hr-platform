import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "@/core/seed/seed";
import { ApiApplication } from "@/server/api-application";
import { MemoryDriver } from "@/server/db/memory-driver";
import { MemoryMailer } from "@/server/providers/email/mailer";
import { MemoryStorage } from "@/server/providers/storage/file-storage";

const ORIGIN = "http://localhost:4000";
const BASE = `${ORIGIN}/api/v1`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.4\n%fake resume\n");

class Client {
  cookie = "";
  constructor(private readonly app: ApiApplication, private readonly ip = "10.0.0.1") {}

  private remember(res: Response) {
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
  }

  async raw(method: "GET" | "POST", route: string, init: { args?: unknown[]; form?: FormData; headers?: Record<string, string> } = {}) {
    const url = method === "GET" && init.args?.length ? `${BASE}/${route}?args=${encodeURIComponent(JSON.stringify(init.args))}` : `${BASE}/${route}`;
    const headers: Record<string, string> = { "x-forwarded-for": this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...init.headers };
    let body: BodyInit | undefined;
    if (init.form) {
      body = init.form;
      headers.origin = ORIGIN;
    } else if (method === "POST") {
      headers["content-type"] = "application/json";
      body = JSON.stringify({ args: init.args ?? [] });
    }
    const res = await this.app.handle(new Request(url, { method, headers, body }));
    this.remember(res);
    return res;
  }

  async json(method: "GET" | "POST", route: string, ...args: unknown[]) {
    const res = await this.raw(method, route, { args });
    return { status: res.status, body: (await res.json()) as { data?: any; error?: { code: string; message: string } } };
  }

  login(email: string, password = DEMO_PASSWORD) {
    return this.json("POST", "auth/login", email, password);
  }

  upload(purpose: string, name: string, type: string, bytes: Uint8Array, subjectUserId?: string) {
    const form = new FormData();
    form.set("file", new File([bytes as BlobPart], name, { type }));
    form.set("purpose", purpose);
    if (subjectUserId) form.set("subjectUserId", subjectUserId);
    return this.raw("POST", "files/upload", { form });
  }
}

describe("HTTP API: files, exports, careers, email, security", () => {
  let driver: MemoryDriver;
  let storage: MemoryStorage;
  let mailer: MemoryMailer;
  let app: ApiApplication;

  beforeEach(() => {
    driver = new MemoryDriver();
    storage = new MemoryStorage();
    mailer = new MemoryMailer();
    app = new ApiApplication({ driver, storage, mailer, appUrl: ORIGIN });
  });

  it("uploads a profile photo, sniffs content and enforces download access", async () => {
    const emp = new Client(app);
    await emp.login("employee@acme.test");
    const fake = await emp.upload("avatar", "me.png", "image/png", new TextEncoder().encode("<html>nope</html>"));
    expect(fake.status).toBe(400);

    const res = await emp.upload("avatar", "me.png", "image/png", PNG);
    expect(res.status).toBe(200);
    const file = ((await res.json()) as { data: { id: string; storageKey?: string } }).data;
    expect(file.storageKey).toBeUndefined();
    expect(storage.objects.size).toBe(1);

    const peer = new Client(app);
    await peer.login("finance@acme.test");
    const dl = await peer.raw("GET", "files/download", { args: [file.id, true] });
    expect(dl.status).toBe(200);
    expect(dl.headers.get("content-type")).toBe("image/png");
    expect(dl.headers.get("content-disposition")).toMatch(/^inline/);

    const other = new Client(app);
    await other.login("hr@brightside.test");
    expect((await other.raw("GET", "files/download", { args: [file.id] })).status).toBe(404);
  });

  it("keeps receipts private to the owner, their managers and finance", async () => {
    const emp = new Client(app);
    await emp.login("employee@acme.test");
    const receipt = ((await (await emp.upload("receipt", "taxi.pdf", "application/pdf", PDF)).json()) as { data: { id: string } }).data;
    const claim = await emp.json("POST", "expenses/submit", { title: "Airport taxi", category: "travel", amount: 2500, date: new Date().toISOString().slice(0, 10), receiptFileId: receipt.id });
    expect(claim.status).toBe(200);
    const recruiter = new Client(app);
    await recruiter.login("recruiter@acme.test");
    expect((await recruiter.raw("GET", "files/download", { args: [receipt.id] })).status).toBe(404);
    const manager = new Client(app);
    await manager.login("manager@acme.test");
    expect((await manager.raw("GET", "files/download", { args: [receipt.id] })).status).toBe(200);
  });

  it("exports CSV with the caller's permissions", async () => {
    const hr = new Client(app);
    await hr.login("hr@acme.test");
    const res = await hr.raw("GET", "exports/download", { args: ["employees", {}, "csv"] });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("acme-employees.csv");
    const text = await res.text();
    expect(text.split("\r\n")[0]).toContain("Annual CTC");

    const emp = new Client(app);
    await emp.login("employee@acme.test");
    const own = await (await emp.raw("GET", "exports/download", { args: ["employees"] })).text();
    expect(own.split("\r\n")[0]).not.toContain("Annual CTC");
    const runs = await hr.json("GET", "payroll/runs");
    const payroll = await emp.raw("GET", "exports/download", { args: ["payroll_register", { runId: runs.body.data?.[0]?.id ?? "x" }] });
    expect(payroll.status).toBe(403);
    expect((await hr.raw("GET", "exports/download", { args: ["employees", {}, "xlsx"] })).status).toBe(501);
  });

  it("serves the public careers page and accepts applications with a resume", async () => {
    const anon = new Client(app, "10.9.9.9");
    const jobs = await anon.json("GET", "public/jobs", "acme");
    expect(jobs.status).toBe(200);
    const job = jobs.body.data.jobs[0];
    expect(job.title).toBeTruthy();
    expect(job).not.toHaveProperty("hiringManagerId");
    expect((await anon.json("GET", "public/jobs", "brightside")).status).toBe(404); // no Hiring module

    const form = new FormData();
    for (const [k, v] of Object.entries({ slug: "acme", jobId: job.id, name: "Zoya Khan", email: "zoya@example.com", phone: "9000000000" })) form.set(k, v);
    form.set("resume", new File([PDF as BlobPart], "zoya.pdf", { type: "application/pdf" }));
    const res = await anon.raw("POST", "public/apply", { form });
    expect(res.status).toBe(200);
    expect(mailer.sent.some((m) => m.to === "zoya@example.com" && m.subject.includes("Application received"))).toBe(true);

    const rec = new Client(app);
    await rec.login("recruiter@acme.test");
    const cands = await rec.json("GET", "recruitment/candidates");
    const zoya = cands.body.data.find((c: { email: string }) => c.email === "zoya@example.com");
    expect(zoya.resumeFileId).toBeTruthy();
    expect((await rec.raw("GET", "files/download", { args: [zoya.resumeFileId] })).status).toBe(200);

    const bot = new FormData();
    for (const [k, v] of Object.entries({ slug: "acme", jobId: job.id, name: "Bot", email: "bot@example.com", website: "spam.example" })) bot.set(k, v);
    expect((await anon.raw("POST", "public/apply", { form: bot })).status).toBe(400);
  });

  it("sends emails only after commit and keeps failures for retry", async () => {
    const emp = new Client(app);
    await emp.login("employee@acme.test");
    const before = mailer.sent.length;
    await emp.json("POST", "helpdesk/raise", { category: "it", subject: "Laptop fan noise", description: "The fan is very loud since yesterday", priority: "low" });
    await emp.json("POST", "auth/requestPasswordReset", "employee@acme.test");
    expect(mailer.sent.length).toBeGreaterThan(before);
    expect(mailer.sent.at(-1)!.text).toContain(`${ORIGIN}/reset-password?token=`);
    expect(((await driver.load()).collections.outbox ?? []).length).toBe(0);

    mailer.failNext = true;
    await emp.json("POST", "auth/requestPasswordReset", "employee@acme.test");
    const pending = (await driver.load()).collections.outbox ?? [];
    expect(pending).toHaveLength(1);
    const owner = new Client(app);
    await owner.login("owner@peoplix.app");
    await owner.json("POST", "system/runDailyJobs", true);
    expect(((await driver.load()).collections.outbox ?? []).length).toBe(0);
  });

  it("throttles repeated failed sign-ins", async () => {
    const attacker = new Client(app, "203.0.113.7");
    for (let i = 0; i < 10; i++) expect((await attacker.login("hr@acme.test", "wrong")).status).toBe(401);
    const blocked = await attacker.login("hr@acme.test", DEMO_PASSWORD);
    expect(blocked.status).toBe(429);
    expect((await new Client(app, "198.51.100.1").login("hr@acme.test")).status).toBe(200);
  });

  it("signs out other devices after a password change", async () => {
    const laptop = new Client(app);
    const phone = new Client(app);
    await laptop.login("employee@acme.test");
    await phone.login("employee@acme.test");
    expect((await laptop.json("POST", "auth/changePassword", DEMO_PASSWORD, "laptop-pass-2026")).status).toBe(200);
    expect((await laptop.json("GET", "session")).body.data.user.email).toBe("employee@acme.test");
    expect((await phone.json("GET", "leave/balances")).status).toBe(401);
  });

  it("protects the cron endpoint with a secret in production", async () => {
    const prod = new ApiApplication({ driver, storage, mailer });
    const env = process.env as Record<string, string | undefined>;
    const prev = { NODE_ENV: env.NODE_ENV, CRON_SECRET: env.CRON_SECRET, SESSION_SECRET: env.SESSION_SECRET };
    Object.assign(env, { NODE_ENV: "production", CRON_SECRET: "s3cret", SESSION_SECRET: "test-secret" });
    try {
      const anon = new Client(prod);
      expect((await anon.raw("GET", "system/cron")).status).toBe(403);
      expect((await anon.raw("GET", "system/cron", { headers: { authorization: "Bearer s3cret" } })).status).toBe(200);
    } finally {
      Object.assign(env, prev);
    }
  });
});
