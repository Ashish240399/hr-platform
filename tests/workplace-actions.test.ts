import { describe, expect, it } from "vitest";
import { setup } from "./helpers";

describe("workplace service action contracts", () => {
  it("covers announcement edit/delete, document deletion, helpdesk replies, and asset inventory CRUD", () => {
    const { c, as } = setup();
    as("manager@acme.test");
    expect(c.announcements.canManage()).toBe(true);
    const manager = c.auth.current()!;
    const announcement = c.announcements.save({
      title: "First update", body: "The initial department message.", audience: "department", departmentId: manager.departmentId,
    });
    expect(c.announcements.save({
      title: "Edited update", body: "The revised department message.", audience: "department", departmentId: manager.departmentId,
    }, announcement.id).title).toBe("Edited update");
    c.announcements.remove(announcement.id);
    expect(c.announcements.feed().some((item) => item.id === announcement.id)).toBe(false);

    as("hr@acme.test");
    const doc = c.documents.save({ title: "Temp policy", category: "policy", body: "Temporary policy content." });
    expect(c.documents.save({ title: "Updated policy", category: "policy", body: "Revised policy content." }, doc.id).title).toBe("Updated policy");
    c.documents.remove(doc.id);
    expect(c.documents.documents().some((item) => item.id === doc.id)).toBe(false);
    expect(c.helpdesk.canManage()).toBe(true);

    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    c.auth.logout();
    as("employee@acme.test");
    const ticket = c.helpdesk.raise({ category: "other", subject: "Comment test", description: "Need a response on this issue." });
    expect(c.helpdesk.comment(ticket.id, "More detail from the requester.").comments).toHaveLength(1);
    c.auth.logout();
    as("hr@acme.test");
    expect(c.helpdesk.comment(ticket.id, "HR has picked up this request.").comments).toHaveLength(2);
    expect(c.helpdesk.update(ticket.id, { assigneeId: employee.id, status: "in_progress" }).assigneeId).toBe(employee.id);

    const asset = c.assets.save({ name: "Test monitor", type: "monitor", serialNo: "TEST-MON-1", value: 1000 });
    expect(asset.status).toBe("available");
    expect(() => c.assets.save({ name: "Duplicate serial", type: "monitor", serialNo: "TEST-MON-1", value: 500 })).toThrow(/already used/i);
    expect(c.assets.save({ name: "Updated test monitor", type: "monitor", serialNo: "TEST-MON-1", value: 1500 }, asset.id).value).toBe(1500);
    c.assets.remove(asset.id);
    expect(c.assets.assets().some((item) => item.id === asset.id)).toBe(false);
  });

  it("limits announcements by audience, authorship, and acknowledgement identity", () => {
    const { c, as } = setup();
    as("manager@acme.test");
    const manager = c.auth.current()!;
    const announcement = {
      title: "Engineering update", body: "A useful update for the team.", audience: "department" as const,
      departmentId: manager.departmentId, pinned: false, requiresAck: true,
    };

    expect(() => c.announcements.save({ ...announcement, audience: "all" })).toThrow(/department only/i);
    const created = c.announcements.save(announcement);
    expect(created.authorId).toBe(manager.id);
    expect(() => c.announcements.remove(c.announcements.feed().find((a) => a.authorId !== manager.id)!.id)).toThrow(/permission/i);

    c.auth.logout();
    as("employee@acme.test");
    const acknowledged = c.announcements.acknowledge(created.id);
    expect(acknowledged.acknowledgedBy).toContain(c.auth.current()!.id);
    expect(c.announcements.acknowledge(created.id).acknowledgedBy.filter((id) => id === c.auth.current()!.id)).toHaveLength(1);
    expect(() => c.announcements.save({ title: "Employee post", body: "Not allowed", audience: "all" })).toThrow(/permission/i);
  });

  it("keeps personal documents private and rejects acknowledgement by another employee", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const manager = c.repos.get("users").findOne({ email: "manager@acme.test" })!;
    const doc = c.documents.save({
      title: "Private letter", category: "letter", body: "Confidential employee letter.", userId: employee.id, requiresAck: true,
    });

    c.auth.logout();
    as("manager@acme.test");
    expect(c.documents.documents().some((d) => d.id === doc.id)).toBe(false);
    expect(() => c.documents.acknowledge(doc.id)).toThrow(/permission/i);
    expect(() => c.documents.save({ title: "Policy", category: "policy", body: "Managers cannot upload this." })).toThrow(/HR admins/i);

    c.auth.logout();
    as("employee@acme.test");
    expect(c.documents.documents().some((d) => d.id === doc.id)).toBe(true);
    expect(c.documents.acknowledge(doc.id).acknowledgedBy).toContain(employee.id);
    expect(c.documents.documents().some((d) => d.userId === manager.id)).toBe(false);
  });

  it("scopes helpdesk tickets and enforces requester versus agent actions", () => {
    const { c, as } = setup();
    as("employee@acme.test");
    const ticket = c.helpdesk.raise({ category: "it", subject: "VPN issue", description: "VPN disconnects each hour." });
    expect(ticket.raisedBy).toBe(c.auth.current()!.id);
    expect(ticket.status).toBe("open");

    expect(c.helpdesk.update(ticket.id, { status: "closed" }).status).toBe("closed");
    expect(() => c.helpdesk.update(ticket.id, { priority: "urgent" })).toThrow(/permission/i);
    expect(() => c.helpdesk.comment(ticket.id, "Follow-up" )).toThrow(/closed/i);

    const payrollTicket = c.repos.get("tickets").findOne({ companyId: c.ctx.companyId(), category: "payroll" })!;
    c.auth.logout();
    as("finance@acme.test");
    expect(c.helpdesk.tickets().some((t) => t.id === payrollTicket.id)).toBe(true);
    expect(() => c.helpdesk.comment(ticket.id, "Cannot see another requester ticket")).toThrow(/permission/i);
    expect(c.helpdesk.update(payrollTicket.id, { status: "in_progress" }).status).toBe("in_progress");
  });

  it("prevents asset double assignment and enforces return-before-status-change", () => {
    const { c, as } = setup();
    as("hr@acme.test");
    const available = c.repos.get("assets").findOne({ companyId: c.ctx.companyId(), status: "available" })!;
    const employee = c.repos.get("users").findOne({ email: "employee@acme.test" })!;
    const assigned = c.assets.assign(available.id, employee.id);
    expect(assigned.status).toBe("assigned");
    expect(() => c.assets.assign(available.id, employee.id)).toThrow(/not available/i);
    expect(() => c.assets.setStatus(available.id, "repair")).toThrow(/Return the asset first/i);
    expect(c.assets.returnAsset(available.id, "repair").status).toBe("repair");
    expect(() => c.assets.setStatus(available.id, "assigned")).toThrow(/Use Assign/i);
    expect(c.assets.assets().some((a) => a.id === available.id)).toBe(true);
  });
});
