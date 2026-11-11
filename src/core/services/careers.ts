import { z } from "zod";
import { conflict, notFound, validation } from "../domain/errors";
import type { Candidate, Company } from "../domain/types";
import { ModuleCatalog } from "../modules/catalog";
import type { ServiceContext } from "./context";
import { parse } from "./base";

const applySchema = z.object({
  jobId: z.string().min(1),
  name: z.string().trim().min(2, "Enter your name").max(80),
  email: z.email("Enter a valid email"),
  phone: z.string().trim().max(20).optional(),
  coverNote: z.string().trim().max(2000).optional(),
  resumeFileId: z.string().optional(),
  /** Honeypot: real people leave it empty. */
  website: z.string().max(0, "Invalid submission").optional(),
});

export interface PublicJob {
  id: string;
  title: string;
  department?: string;
  location?: string;
  employmentType: string;
  description: string;
  postedAt: string;
}

/**
 * Public careers site for a company (no sign-in). Only open jobs of
 * companies that have the Hiring module are exposed, and only the fields a
 * candidate needs.
 */
export class PublicCareersService {
  constructor(private readonly ctx: ServiceContext) {}

  private company(slug: string): Company {
    const company = this.ctx.repo("companies").findOne({ slug: String(slug ?? "") });
    if (!company || company.status === "suspended") throw notFound("Careers page");
    const plan = this.ctx.repo("plans").findById(company.planId);
    if (!ModuleCatalog.effective(company, plan).includes("recruitment")) throw notFound("Careers page");
    return company;
  }

  /** Company id for a slug (used by the upload handler before registering a resume). */
  companyId(slug: string): string {
    return this.company(slug).id;
  }

  jobs(slug: string): { company: { name: string; industry: string; country: string }; jobs: PublicJob[] } {
    const company = this.company(slug);
    const depts = new Map(this.ctx.repo("departments").findAll({ where: { companyId: company.id } }).map((d) => [d.id, d.name] as const));
    const locs = new Map(this.ctx.repo("locations").findAll({ where: { companyId: company.id } }).map((l) => [l.id, `${l.name}, ${l.city}`] as const));
    const jobs = this.ctx
      .repo("jobs")
      .findAll({ where: { companyId: company.id, status: "open" } })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((j) => ({
        id: j.id,
        title: j.title,
        department: j.departmentId ? depts.get(j.departmentId) : undefined,
        location: j.locationId ? locs.get(j.locationId) : undefined,
        employmentType: j.employmentType,
        description: j.description,
        postedAt: j.createdAt.slice(0, 10),
      }));
    return { company: { name: company.name, industry: company.industry, country: company.country }, jobs };
  }

  apply(slug: string, input: z.input<typeof applySchema>): { received: true } {
    const company = this.company(slug);
    const data = parse(applySchema, input);
    const job = this.ctx.repo("jobs").findById(data.jobId);
    if (!job || job.companyId !== company.id || job.status !== "open") throw validation("This opening is no longer accepting applications");
    const email = data.email.toLowerCase();
    if (this.ctx.repo("candidates").findAll({ where: { companyId: company.id, jobId: job.id } }).some((c) => c.email === email))
      throw conflict("You have already applied for this role");
    if (data.resumeFileId) {
      const file = this.ctx.repo("files").findById(data.resumeFileId);
      if (!file || file.companyId !== company.id || file.purpose !== "resume" || file.uploadedBy) throw validation("Upload your resume again");
    }
    const candidate: Omit<Candidate, "id" | "createdAt" | "updatedAt"> = {
      companyId: company.id, jobId: job.id, name: data.name, email, phone: data.phone, coverNote: data.coverNote,
      resumeFileId: data.resumeFileId, source: "careers_page", stage: "applied",
    };
    this.ctx.repo("candidates").create(candidate);
    const recruiters = this.ctx
      .repo("users")
      .findAll({ where: { companyId: company.id } })
      .filter((u) => (u.role === "recruiter" || u.role === "hr_admin" || u.id === job.hiringManagerId) && u.status !== "exited" && u.status !== "disabled");
    for (const r of recruiters) {
      this.ctx.repo("notifications").create({ companyId: company.id, userId: r.id, title: "New application", body: `${data.name} applied for ${job.title}`, link: "/app/recruitment", read: false });
      if (company.settings.emailNotifications !== false)
        this.ctx.queueEmail(r.email, this.ctx.emails.notification("New application", `${data.name} applied for ${job.title}`, "/app/recruitment"), company.id);
    }
    this.ctx.queueEmail(email, this.ctx.emails.applicationReceived(data.name, job.title, company.name), company.id);
    return { received: true };
  }
}
