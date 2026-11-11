import type { Company, User } from "../domain/types";
import { shiftDays, today } from "../infrastructure/dates";
import type { KeyValueStore } from "../infrastructure/kv-store";
import type { ServiceContext } from "./context";

const LAST_RUN_KEY = "jobs:daily:lastRun";

export interface DailyJobResult {
  date: string;
  skipped: boolean;
  notifications: number;
}

/**
 * Once-a-day housekeeping, triggered by a scheduler (Vercel Cron, EventBridge,
 * crontab …) calling POST /api/v1/system/runDailyJobs. Runs at most once per
 * date. Leave accrual and carry-forward are computed on read, so they need no
 * job.
 */
export class DailyJobs {
  private count = 0;

  constructor(private readonly ctx: ServiceContext, private readonly store: KeyValueStore) {}

  private notify(company: Company, user: User, title: string, body: string, link?: string) {
    this.ctx.repo("notifications").create({ companyId: company.id, userId: user.id, title, body, link, read: false });
    if (company.settings.emailNotifications !== false) this.ctx.queueEmail(user.email, this.ctx.emails.notification(title, body, link), company.id);
    this.count++;
  }

  run(force = false): DailyJobResult {
    const date = today();
    if (!force && this.store.get(LAST_RUN_KEY) === date) return { date, skipped: true, notifications: 0 };
    this.count = 0;
    const users = this.ctx.repo("users").findAll();
    const active = (u: User) => u.status !== "exited" && u.status !== "disabled";
    const mmdd = date.slice(5);
    const inAWeek = shiftDays(date, 7);
    const tomorrow = shiftDays(date, 1);

    for (const company of this.ctx.repo("companies").findAll()) {
      if (company.status === "suspended") continue;
      const people = users.filter((u) => u.companyId === company.id && active(u));
      const hr = people.filter((u) => u.role === "hr_admin");
      const byId = new Map(people.map((u) => [u.id, u] as const));

      for (const u of people) {
        // Probation ending in exactly a week: tell HR and the manager.
        if (u.probationEndsAt === inAWeek && !u.confirmedAt)
          for (const r of [...hr, ...(u.managerId && byId.get(u.managerId) ? [byId.get(u.managerId)!] : [])])
            this.notify(company, r, "Probation ending soon", `${u.name}'s probation ends on ${u.probationEndsAt}. Confirm or extend it.`, `/app/employees/${u.id}`);
        if (u.dateOfBirth?.slice(5) === mmdd) this.notify(company, u, "Happy birthday! 🎂", `Everyone at ${company.name} wishes you a wonderful day.`, "/app");
        if (u.joiningDate && u.joiningDate.slice(5) === mmdd && u.joiningDate < date) {
          const years = Number(date.slice(0, 4)) - Number(u.joiningDate.slice(0, 4));
          this.notify(company, u, `Happy ${years}-year work anniversary! 🎉`, `Thank you for ${years} year(s) with ${company.name}.`, "/app");
          if (u.managerId && byId.get(u.managerId)) this.notify(company, byId.get(u.managerId)!, "Work anniversary", `${u.name} completes ${years} year(s) today.`, `/app/employees/${u.id}`);
        }
      }

      for (const i of this.ctx.repo("interviews").findAll({ where: { companyId: company.id, status: "scheduled" } }))
        if (i.scheduledAt.startsWith(tomorrow))
          for (const id of i.interviewerIds) {
            const u = byId.get(id);
            const c = this.ctx.repo("candidates").findById(i.candidateId);
            if (u && c) this.notify(company, u, "Interview tomorrow", `${c.name} · ${i.round} at ${i.scheduledAt.slice(11, 16)}`, "/app/recruitment");
          }

      for (const c of this.ctx.repo("compOffs").findAll({ where: { companyId: company.id, status: "approved" } }))
        if (c.expiresOn === inAWeek && byId.get(c.userId)) this.notify(company, byId.get(c.userId)!, "Comp-off expiring", `Your comp-off for ${c.workedOn} lapses on ${c.expiresOn}.`, "/app/leave");

      if (company.status === "trial" && company.trialEndsAt && company.trialEndsAt <= inAWeek && company.trialEndsAt >= date)
        for (const owner of users.filter((u) => u.role === "super_admin")) {
          // Platform owners have no tenant inbox: email only.
          this.ctx.queueEmail(owner.email, this.ctx.emails.notification("Trial ending", `${company.name}'s trial ends on ${company.trialEndsAt}.`, `/platform/companies/${company.id}`));
          this.count++;
        }
    }
    this.store.set(LAST_RUN_KEY, date);
    return { date, skipped: false, notifications: this.count };
  }
}
