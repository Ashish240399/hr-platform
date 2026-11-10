import { z } from "zod";
import { conflict, forbidden, validation } from "../domain/errors";
import type { Announcement, Asset, AuditEntry, CompanyDocument, Ticket, User } from "../domain/types";
import { today } from "../infrastructure/dates";
import { nowIso } from "../infrastructure/ids";
import { parse, TenantService } from "./base";
import type { ServiceContext } from "./context";

const announcementSchema = z.object({
  title: z.string().trim().min(3, "Add a title").max(120),
  body: z.string().trim().min(3, "Write something").max(5000),
  audience: z.enum(["all", "department"]).default("all"),
  departmentId: z.string().optional().transform((v) => v || undefined),
  pinned: z.boolean().default(false),
  requiresAck: z.boolean().default(false),
});

export class AnnouncementService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "announcements");
  }

  private canPost(actor: User) {
    return actor.role === "hr_admin" || actor.role === "manager";
  }
  canManage() {
    const a = this.ctx.actor();
    return !!a && this.canPost(a);
  }

  feed(): Announcement[] {
    const actor = this.guard();
    return this.list("announcements")
      .filter((a) => actor.role === "hr_admin" || a.authorId === actor.id || a.audience === "all" || a.departmentId === actor.departmentId)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  }

  save(input: z.input<typeof announcementSchema>, id?: string): Announcement {
    const actor = this.guard();
    if (!this.canPost(actor)) throw forbidden();
    const data = parse(announcementSchema, input);
    if (data.audience === "department" && !data.departmentId) throw validation("Pick a department");
    if (actor.role === "manager" && data.audience === "all") throw forbidden("Managers can post to their department only");
    if (id) {
      const current = this.get("announcements", id);
      if (current.authorId !== actor.id && actor.role !== "hr_admin") throw forbidden();
      return this.patch("announcements", id, data);
    }
    return this.insert("announcements", { ...data, authorId: actor.id, acknowledgedBy: [] });
  }

  acknowledge(id: string): Announcement {
    const actor = this.guard();
    const a = this.get("announcements", id);
    if (a.acknowledgedBy.includes(actor.id)) return a;
    return this.patch("announcements", id, { acknowledgedBy: [...a.acknowledgedBy, actor.id] });
  }

  remove(id: string) {
    const actor = this.guard();
    const a = this.get("announcements", id);
    if (a.authorId !== actor.id && actor.role !== "hr_admin") throw forbidden();
    this.destroy("announcements", id);
  }
}

const documentSchema = z.object({
  title: z.string().trim().min(3).max(120),
  category: z.enum(["policy", "handbook", "letter", "form", "other"]),
  body: z.string().trim().min(3).max(20000),
  userId: z.string().optional().transform((v) => v || undefined),
  requiresAck: z.boolean().default(false),
});

export class DocumentService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "documents");
  }

  /** Company documents for everyone; personal letters for the employee and HR. */
  documents(): CompanyDocument[] {
    const actor = this.guard();
    return this.list("documents")
      .filter((d) => !d.userId || d.userId === actor.id || actor.role === "hr_admin")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  save(input: z.input<typeof documentSchema>, id?: string): CompanyDocument {
    const actor = this.requireHr();
    const data = parse(documentSchema, input);
    if (id) return this.patch("documents", id, data);
    const doc = this.insert("documents", { ...data, uploadedBy: actor.id, acknowledgedBy: [] });
    if (data.userId) this.notify(data.userId, "New document", `${data.title} was shared with you`, "/app/documents");
    return doc;
  }

  acknowledge(id: string): CompanyDocument {
    const actor = this.guard();
    const d = this.get("documents", id);
    if (d.userId && d.userId !== actor.id) throw forbidden();
    if (d.acknowledgedBy.includes(actor.id)) return d;
    return this.patch("documents", id, { acknowledgedBy: [...d.acknowledgedBy, actor.id] });
  }

  remove(id: string) {
    this.requireHr();
    this.destroy("documents", id);
  }
}

const ticketSchema = z.object({
  category: z.enum(["it", "hr", "payroll", "facilities", "other"]),
  subject: z.string().trim().min(3, "Add a subject").max(120),
  description: z.string().trim().min(5, "Describe the issue").max(4000),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
});

export class HelpdeskService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "helpdesk");
  }

  private isAgent(actor: User) {
    return actor.role === "hr_admin" || actor.role === "finance";
  }
  canManage() {
    const a = this.ctx.actor();
    return !!a && this.isAgent(a);
  }

  /** Agents see the queue (finance sees payroll tickets); employees their own. */
  tickets(): Ticket[] {
    const actor = this.guard();
    return this.list("tickets")
      .filter((t) =>
        actor.role === "hr_admin" ||
        t.raisedBy === actor.id ||
        t.assigneeId === actor.id ||
        (actor.role === "finance" && t.category === "payroll"),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  raise(input: z.input<typeof ticketSchema>): Ticket {
    const actor = this.guard();
    const data = parse(ticketSchema, input);
    const ticket = this.insert("tickets", { ...data, raisedBy: actor.id, status: "open", comments: [] });
    for (const hr of this.access.companyUsers().filter((u) => u.role === "hr_admin"))
      this.notify(hr.id, "New ticket", `${actor.name}: ${data.subject}`, "/app/helpdesk");
    return ticket;
  }

  private visible(id: string): Ticket {
    const t = this.get("tickets", id);
    if (!this.tickets().some((x) => x.id === id)) throw forbidden();
    return t;
  }

  comment(id: string, body: string): Ticket {
    const actor = this.guard();
    const t = this.visible(id);
    const text = parse(z.string().trim().min(1, "Write a comment").max(2000), body);
    if (t.status === "closed") throw conflict("This ticket is closed");
    const updated = this.patch("tickets", id, { comments: [...t.comments, { authorId: actor.id, body: text, at: nowIso() }] });
    const target = actor.id === t.raisedBy ? t.assigneeId : t.raisedBy;
    if (target) this.notify(target, "Ticket update", `${actor.name} replied on "${t.subject}"`, "/app/helpdesk");
    return updated;
  }

  update(id: string, patch: { status?: Ticket["status"]; assigneeId?: string; priority?: Ticket["priority"] }): Ticket {
    const actor = this.guard();
    const t = this.visible(id);
    const data = parse(
      z.object({
        status: z.enum(["open", "in_progress", "resolved", "closed"]).optional(),
        assigneeId: z.string().optional(),
        priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
      }),
      patch,
    );
    if (!this.isAgent(actor)) {
      // Requesters may only close or reopen their own ticket.
      if (t.raisedBy !== actor.id || data.assigneeId || data.priority || (data.status && !["closed", "open"].includes(data.status)))
        throw forbidden();
    }
    const updated = this.patch("tickets", id, data);
    if (data.status && data.status !== t.status) this.notify(t.raisedBy, "Ticket status", `"${t.subject}" is now ${data.status.replace("_", " ")}`, "/app/helpdesk");
    return updated;
  }
}

const assetSchema = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["laptop", "monitor", "phone", "id_card", "furniture", "other"]),
  serialNo: z.string().trim().min(1).max(60),
  value: z.number().min(0).max(100_000_000).default(0),
});

export class AssetService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "assets");
  }

  assets(): Asset[] {
    const actor = this.guard();
    const all = this.list("assets").sort((a, b) => a.name.localeCompare(b.name));
    return actor.role === "hr_admin" ? all : all.filter((a) => a.assignedTo && this.access.canSee(a.assignedTo, actor));
  }

  save(input: z.input<typeof assetSchema>, id?: string): Asset {
    this.requireHr();
    const data = parse(assetSchema, input);
    const clash = this.list("assets").find((a) => a.serialNo === data.serialNo && a.id !== id);
    if (clash) throw conflict(`Serial number already used by ${clash.name}`);
    return id ? this.patch("assets", id, data) : this.insert("assets", { ...data, status: "available" });
  }

  assign(id: string, userId: string): Asset {
    this.requireHr();
    const user = this.ctx.repo("users").findById(userId);
    if (!user || user.companyId !== this.ctx.companyId()) throw validation("Employee not found");
    this.get("assets", id);
    const updated = this.ctx.repo("assets").updateIf(id, { status: "available" }, { status: "assigned", assignedTo: userId, assignedAt: today() });
    if (!updated) throw conflict("This asset is not available");
    this.ctx.emit("assets", "update", id);
    this.notify(userId, "Asset assigned", `${updated.name} (${updated.serialNo}) was assigned to you`, "/app/assets");
    this.audit("asset.assign", "assets", `Assigned ${updated.name} to ${user.name}`, id);
    return updated;
  }

  returnAsset(id: string, condition: "available" | "repair" = "available"): Asset {
    this.requireHr();
    const a = this.get("assets", id);
    if (a.status !== "assigned") throw conflict("This asset is not assigned");
    this.audit("asset.return", "assets", `Returned ${a.name}`, id);
    return this.patch("assets", id, { status: condition, assignedTo: undefined, assignedAt: undefined });
  }

  setStatus(id: string, status: Asset["status"]): Asset {
    this.requireHr();
    const a = this.get("assets", id);
    if (a.status === "assigned") throw conflict("Return the asset first");
    if (status === "assigned") throw validation("Use Assign");
    return this.patch("assets", id, { status });
  }

  remove(id: string) {
    this.requireHr();
    const a = this.get("assets", id);
    if (a.status === "assigned") throw conflict("Return the asset first");
    this.destroy("assets", id);
  }
}

export class AuditService extends TenantService {
  constructor(ctx: ServiceContext) {
    super(ctx, "audit");
  }
  entries(): AuditEntry[] {
    this.requireHr();
    return this.list("audit").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
