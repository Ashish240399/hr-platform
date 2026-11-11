import { describe, expect, it } from "vitest";
import { DEMO_PASSWORD } from "@/core/seed/seed";
import { setup } from "./helpers";

describe("authentication and stored sessions", () => {
  it("normalizes email addresses and rejects incorrect credentials without creating a session", () => {
    const { c } = setup();

    expect(c.auth.login("  EMPLOYEE@ACME.TEST ", DEMO_PASSWORD).role).toBe("employee");
    c.auth.logout();
    expect(() => c.auth.login("employee@acme.test", "wrong-password")).toThrow(/Incorrect email or password/);
    expect(c.auth.current()).toBeUndefined();
  });

  it.each(["disabled", "exited"] as const)("rejects a %s account at login and invalidates its active session", (status) => {
    const { c, as } = setup();
    as("employee@acme.test");
    const user = c.auth.current()!;
    c.repos.get("users").update(user.id, { status });
    expect(c.auth.current()).toBeUndefined();
    expect(() => c.auth.login(user.email, DEMO_PASSWORD)).toThrow(/no longer active/);
  });

  it("activates an invited employee only after a valid first sign-in", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const { user, temporaryPassword } = c.employees.create({
      name: "Invitee Person", email: "invitee@acme.test", role: "employee",
    });
    expect(user.status).toBe("invited");
    c.auth.logout();
    expect(() => c.auth.login("invitee@acme.test", "bad-password")).toThrow();
    expect(c.repos.get("users").findById(user.id)?.status).toBe("invited");
    c.auth.login("invitee@acme.test", temporaryPassword);
    expect(c.repos.get("users").findById(user.id)?.status).toBe("active");
  });

  it("fails closed for malformed and structurally invalid stored sessions", () => {
    const { c } = setup();

    for (const raw of ["{", "null", "[]", JSON.stringify({ userId: 42 }), JSON.stringify({ userId: " " })]) {
      c.store.set("session", raw);
      expect(c.auth.current()).toBeUndefined();
      expect(c.ctx.session()).toBeUndefined();
      expect(c.store.get("session")).toBeNull();
    }
  });

  it("takes role and tenant identity from the user record, not extra session fields", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const employee = c.auth.current()!;
    c.store.set("session", JSON.stringify({ userId: employee.id, role: "super_admin", companyId: "forged" }));

    expect(c.auth.current()?.role).toBe("employee");
    expect(c.ctx.companyId()).toBe(employee.companyId);
    expect(() => c.platform.companies()).toThrow(/Platform owner/);
  });

  it("requires a signed-in actor for protected service methods and clears the session on logout", () => {
    const { c, as } = setup();
    expect(() => c.employees.directory()).toThrow(/sign in/i);
    as("employee@acme.test");
    c.auth.logout();
    expect(c.auth.current()).toBeUndefined();
    expect(c.store.get("session")).toBeNull();
    expect(() => c.employees.directory()).toThrow(/sign in/i);
  });

  it("validates password changes and rejects the old password afterward", () => {
    const { c, as } = setup();
    as("employee@acme.test");

    expect(() => c.auth.changePassword("incorrect", "new-password")).toThrow(/Current password/);
    expect(() => c.auth.changePassword(DEMO_PASSWORD, "short")).toThrow(/8 characters/);
    c.auth.changePassword(DEMO_PASSWORD, "new-password");
    c.auth.logout();
    expect(() => c.auth.login("employee@acme.test", DEMO_PASSWORD)).toThrow(/Incorrect email or password/);
    expect(c.auth.login("employee@acme.test", "new-password").email).toBe("employee@acme.test");
  });

  it("blocks tenant access immediately after the platform suspends its workspace", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const companyId = c.ctx.companyId();
    // Simulate the platform owner changing the tenant while this session remains open.
    c.repos.get("companies").update(companyId, { status: "suspended" });

    expect(c.auth.current()?.role).toBe("employee");
    expect(c.ctx.canAccess("dashboard")).toBe(false);
    expect(() => c.employees.directory()).toThrow(/suspended/);
  });

  it("restricts impersonation to the platform owner and allows the owner to stop it", () => {
    const { c, as } = setup();
    as("manager@acme.test");
    const acme = c.repos.get("companies").findOne({ slug: "acme" })!;
    expect(() => c.auth.impersonate(acme.id)).toThrow(/permission/i);

    c.auth.logout();
    as("owner@peoplix.app");
    c.auth.impersonate(acme.id);
    expect(c.auth.current()?.role).toBe("hr_admin");
    expect(c.auth.impersonator()?.role).toBe("super_admin");
    c.auth.stopImpersonating();
    expect(c.auth.current()?.role).toBe("super_admin");
    expect(c.auth.impersonator()).toBeUndefined();
  });
});
