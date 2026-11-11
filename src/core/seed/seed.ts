import type { Company, ID, ModuleId, User } from "../domain/types";
import { withDeterministicIds } from "../infrastructure/ids";
import { daysInMonth, monthKey, shiftDays, today, weekday } from "../infrastructure/dates";
import type { KeyValueStore } from "../infrastructure/kv-store";
import { DEFAULT_PLANS, ModuleCatalog } from "../modules/catalog";
import type { RepositoryFactory } from "../repositories/key-value-repository";
import { computeSalary } from "../services/money";
import { DEFAULT_SETTINGS } from "../services/platform";
import type { PasswordHasher } from "../infrastructure/password-hasher";
import { DEMO_PASSWORD } from "./personas";

export { DEMO_PASSWORD, DEMO_PERSONAS } from "./personas";

export const SEED_VERSION = "1";

/** Deterministic pseudo-random numbers so the demo looks the same every time. */
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export function ensureSeeded(repos: RepositoryFactory, store: KeyValueStore, passwords: PasswordHasher) {
  if (store.get("seedVersion") === SEED_VERSION) return;
  const demoHash = passwords.hash(DEMO_PASSWORD);
  withDeterministicIds(`peoplix-seed-${SEED_VERSION}`, () => seed(repos, demoHash));
  store.set("seedVersion", SEED_VERSION);
}

function seed(repos: RepositoryFactory, demoHash: string) {
  const r = rng(42);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const t = today();
  const year = t.slice(0, 4);

  repos.get("plans").createMany(DEFAULT_PLANS.map((p) => ({ ...p })));

  repos.get("users").create({
    name: "Priya Platform",
    email: "owner@peoplix.app",
    password: demoHash,
    role: "super_admin",
    status: "active",
  });

  const makeCompany = (c: Partial<Company> & Pick<Company, "name" | "slug" | "planId" | "template">): Company => {
    const plan = DEFAULT_PLANS.find((p) => p.id === c.planId)!;
    return repos.get("companies").create({
      industry: "Technology",
      country: "India",
      contactEmail: `admin@${c.slug}.test`,
      status: "active",
      enabledModules: ModuleCatalog.resolve(plan.modules),
      addOnModules: [],
      settings: { ...DEFAULT_SETTINGS },
      ...c,
    });
  };

  const acme = makeCompany({ name: "Acme Technologies", slug: "acme", planId: "enterprise", template: "services", industry: "Software" });
  const bright = makeCompany({ name: "Brightside Retail", slug: "brightside", planId: "growth", template: "manufacturing", industry: "Retail", settings: { ...DEFAULT_SETTINGS, workWeek: [1, 2, 3, 4, 5, 6] } });
  const nimbus = makeCompany({ name: "Nimbus Labs", slug: "nimbus", planId: "starter", template: "startup", status: "trial", trialEndsAt: shiftDays(t, 9) });

  for (const company of [acme, bright, nimbus]) {
    seedCompany(repos, company, r, pick, t, year, demoHash);
  }
}

const FIRST = ["Aarav", "Diya", "Kabir", "Ananya", "Rohan", "Isha", "Vikram", "Meera", "Arjun", "Sara", "Neil", "Tara", "Kunal", "Zoya", "Dev", "Nisha", "Rahul", "Pooja", "Aditya", "Riya", "Farhan", "Lina", "Omar", "Kavya"];
const LAST = ["Sharma", "Iyer", "Khan", "Menon", "Gupta", "Reddy", "Das", "Patel", "Nair", "Bose", "Singh", "Rao"];

function seedCompany(
  repos: RepositoryFactory,
  company: Company,
  r: () => number,
  pick: <T>(xs: readonly T[]) => T,
  t: string,
  year: string,
  demoHash: string,
) {
  const cid = company.id;
  const isAcme = company.slug === "acme";
  const size = isAcme ? 22 : company.slug === "brightside" ? 12 : 6;
  const has = (m: ModuleId) => ModuleCatalog.effective(company, DEFAULT_PLANS.find((p) => p.id === company.planId)).includes(m);

  const depts = repos.get("departments").createMany(
    (isAcme
      ? [["Engineering", "ENG"], ["Product", "PRD"], ["Sales", "SAL"], ["Human Resources", "HR"], ["Finance", "FIN"]]
      : company.slug === "brightside"
        ? [["Store Operations", "OPS"], ["Merchandising", "MER"], ["Human Resources", "HR"]]
        : [["Engineering", "ENG"], ["Operations", "OPS"]]
    ).map(([name, code]) => ({ companyId: cid, name, code, costCenter: `CC-${code}` })),
  );
  const desigs = repos.get("designations").createMany(
    [["Associate", 1], ["Senior Associate", 2], ["Lead", 3], ["Manager", 4], ["Director", 5]].map(([name, level]) => ({
      companyId: cid, name: name as string, level: level as number,
    })),
  );
  const locs = repos.get("locations").createMany(
    (isAcme ? [["Bengaluru HQ", "Bengaluru"], ["Pune Office", "Pune"]] : [["Head Office", company.slug === "brightside" ? "Mumbai" : "Hyderabad"]]).map(
      ([name, city]) => ({
        companyId: cid, name, city, country: "India",
        // Demo geo-fence on the Pune office (Hinjewadi), 500 m.
        ...(name === "Pune Office" ? { latitude: 18.5913, longitude: 73.7389, radiusMeters: 500 } : {}),
      }),
    ),
  );
  const dept = (code: string) => depts.find((d) => d.code === code)?.id ?? depts[0].id;
  const desig = (level: number) => desigs.find((d) => d.level === level)!.id;

  const users: User[] = [];
  const add = (u: Partial<User> & Pick<User, "name" | "email" | "role">) => {
    const created = repos.get("users").create({
      companyId: cid,
      password: demoHash,
      status: "active",
      employeeCode: `EMP${String(users.length + 1).padStart(3, "0")}`,
      employmentType: "full_time",
      locationId: locs[0].id,
      joiningDate: shiftDays(t, -Math.floor(200 + r() * 1200)),
      gender: pick(["male", "female"] as const),
      dateOfBirth: `${1985 + Math.floor(r() * 15)}-${String(1 + Math.floor(r() * 12)).padStart(2, "0")}-${String(1 + Math.floor(r() * 27)).padStart(2, "0")}`,
      phone: `+91 9${Math.floor(100000000 + r() * 899999999)}`,
      bankAccount: `XXXX${Math.floor(1000 + r() * 8999)}`,
      pan: `ABCDE${Math.floor(1000 + r() * 8999)}F`,
      ...u,
    });
    users.push(created);
    return created;
  };

  const hr = add({ name: isAcme ? "Hema Rao" : company.slug === "brightside" ? "Harsh Mehta" : "Nina Kapoor", email: `hr@${company.slug}.test`, role: "hr_admin", departmentId: dept("HR"), designationId: desig(4), annualCtc: 1_800_000 });
  let manager: User = hr;
  let employee: User | undefined;
  if (isAcme) {
    const cto = add({ name: "Sanjay Verma", email: "cto@acme.test", role: "manager", departmentId: dept("ENG"), designationId: desig(5), annualCtc: 4_800_000 });
    manager = add({ name: "Maya Nair", email: "manager@acme.test", role: "manager", departmentId: dept("ENG"), designationId: desig(4), managerId: cto.id, annualCtc: 3_200_000 });
    employee = add({ name: "Ethan D'Souza", email: "employee@acme.test", role: "employee", departmentId: dept("ENG"), designationId: desig(2), managerId: manager.id, annualCtc: 1_400_000, joiningDate: shiftDays(t, -400) });
    add({ name: "Farah Ali", email: "finance@acme.test", role: "finance", departmentId: dept("FIN"), designationId: desig(3), managerId: hr.id, annualCtc: 1_600_000 });
    add({ name: "Rhea Kulkarni", email: "recruiter@acme.test", role: "recruiter", departmentId: dept("HR"), designationId: desig(2), managerId: hr.id, annualCtc: 1_100_000 });
    const sales = add({ name: "Leo Fernandes", email: "sales.lead@acme.test", role: "manager", departmentId: dept("SAL"), designationId: desig(4), annualCtc: 2_600_000, locationId: locs[1].id });
    repos.get("departments").update(dept("ENG"), { headId: cto.id });
    repos.get("departments").update(dept("SAL"), { headId: sales.id });
    repos.get("departments").update(dept("HR"), { headId: hr.id });
  }
  const managers = users.filter((u) => u.role === "manager");
  let i = 0;
  while (users.length < size) {
    const name = `${FIRST[(i * 7 + company.slug.length) % FIRST.length]} ${LAST[(i * 5 + 3) % LAST.length]}`;
    const m = managers.length ? managers[i % managers.length] : hr;
    add({
      name,
      email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${company.slug}.test`,
      role: "employee",
      departmentId: m.departmentId ?? depts[i % depts.length].id,
      designationId: desig(1 + (i % 3)),
      managerId: m.id,
      annualCtc: Math.round((500_000 + r() * 1_500_000) / 10_000) * 10_000,
      employmentType: i % 9 === 8 ? "contract" : i % 11 === 10 ? "intern" : "full_time",
      locationId: locs[i % locs.length].id,
    });
    i++;
  }
  // A recent joiner for onboarding
  const joiner = users[users.length - 1];
  repos.get("users").update(joiner.id, { joiningDate: shiftDays(t, -3), probationEndsAt: shiftDays(t, 177) });
  if (!employee) employee = users.find((u) => u.role === "employee");

  if (isAcme)
    repos.get("shifts").createMany([
      { companyId: cid, name: "Morning", start: "07:00", end: "15:30", graceMinutes: 10, color: "#f59e0b" },
      { companyId: cid, name: "Night", start: "21:00", end: "06:00", graceMinutes: 15, color: "#6366f1" },
    ]);

  /* --------------------------- leave --------------------------- */
  const leaveTypes = repos.get("leaveTypes").createMany([
    { companyId: cid, name: "Casual Leave", code: "CL", annualQuota: 12, paid: true, carryForward: false, color: "#6366f1" },
    { companyId: cid, name: "Sick Leave", code: "SL", annualQuota: 8, paid: true, carryForward: false, color: "#ef4444" },
    { companyId: cid, name: "Earned Leave", code: "EL", annualQuota: 15, paid: true, carryForward: true, color: "#10b981", accrual: "monthly", carryForwardLimit: 30, encashable: true },
    { companyId: cid, name: "Unpaid Leave", code: "LOP", annualQuota: 365, paid: false, carryForward: false, color: "#64748b" },
    { companyId: cid, name: "Comp Off", code: "CO", annualQuota: 0, paid: true, carryForward: false, color: "#f59e0b", isCompOff: true },
  ]);
  repos.get("holidays").createMany(
    [
      ["Republic Day", "01-26", false], ["Holi", "03-14", false], ["Good Friday", "04-18", true], ["Labour Day", "05-01", true],
      ["Independence Day", "08-15", false], ["Gandhi Jayanti", "10-02", false], ["Diwali", "10-20", false],
      ["Guru Nanak Jayanti", "11-24", true], ["Christmas", "12-25", false],
    ].map(([name, md, optional]) => ({ companyId: cid, name: name as string, date: `${year}-${md}`, optional: optional as boolean })),
  );

  const leaveReqs = [
    { u: employee!, type: 0, from: shiftDays(t, 6), to: shiftDays(t, 7), status: "pending" as const, reason: "Family function" },
    { u: users[users.length - 2], type: 1, from: shiftDays(t, -12), to: shiftDays(t, -11), status: "approved" as const, reason: "Fever" },
    { u: users[users.length - 3], type: 2, from: shiftDays(t, -1), to: shiftDays(t, 2), status: "approved" as const, reason: "Vacation" },
    { u: users[users.length - 4], type: 0, from: shiftDays(t, 3), to: shiftDays(t, 3), status: "pending" as const, reason: "Personal work" },
    { u: employee!, type: 1, from: shiftDays(t, -40), to: shiftDays(t, -40), status: "approved" as const, reason: "Doctor visit" },
    { u: users[users.length - 5], type: 3, from: shiftDays(t, -30), to: shiftDays(t, -29), status: "approved" as const, reason: "Extended travel" },
  ];
  repos.get("leaveRequests").createMany(
    leaveReqs.map((l) => ({
      companyId: cid, userId: l.u.id, leaveTypeId: leaveTypes[l.type].id, from: l.from, to: l.to, halfDay: false,
      days: Math.max(1, Math.round((Date.parse(l.to) - Date.parse(l.from)) / 86_400_000) + 1), reason: l.reason,
      status: l.status, approverId: l.u.managerId, reviewedBy: l.status === "approved" ? l.u.managerId : undefined,
    })),
  );

  /* ------------------------- attendance ------------------------ */
  const records = [];
  for (let d = 30; d >= 1; d--) {
    const date = shiftDays(t, -d);
    if (!company.settings.workWeek.includes(weekday(date))) continue;
    for (const u of users) {
      const roll = r();
      if (roll < 0.05) continue; // no record → absent
      const inMin = 9 * 60 + 15 + Math.floor(r() * 45);
      const outMin = inMin + 8 * 60 + Math.floor(r() * 90);
      const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      records.push({
        companyId: cid, userId: u.id, date, clockIn: fmt(inMin), clockOut: fmt(outMin),
        status: roll < 0.1 ? ("wfh" as const) : inMin > 9 * 60 + 45 ? ("late" as const) : ("present" as const),
        workMinutes: outMin - inMin, source: "web" as const,
      });
    }
  }
  repos.get("attendance").createMany(records);
  if (employee) {
    repos.get("regularizations").create({
      companyId: cid, userId: employee.id, date: shiftDays(t, -2), clockIn: "09:30", clockOut: "18:45",
      reason: "Forgot to clock out after client call", status: "pending", approverId: employee.managerId,
    });
  }

  /* ---------------------- announcements / docs ------------------ */
  repos.get("announcements").createMany([
    { companyId: cid, title: "Welcome to the new HR portal", body: "Apply leave, clock in and download payslips from one place. Reach out to HR on the helpdesk for any questions.", audience: "all", pinned: true, authorId: hr.id, requiresAck: false, acknowledgedBy: [] },
    { companyId: cid, title: "Updated work-from-home policy", body: "Employees can work from home up to two days a week with manager approval. Please read and acknowledge the policy in Documents.", audience: "all", pinned: false, authorId: hr.id, requiresAck: true, acknowledgedBy: [] },
  ]);
  repos.get("documents").createMany([
    { companyId: cid, title: "Employee Handbook", category: "handbook", body: "Our values, working hours, code of conduct, leave policy and benefits.\n\n1. Working hours are 9:30 to 18:30.\n2. Leave must be applied in advance except for sickness.\n3. Respect, integrity and ownership guide everything we do.", requiresAck: true, acknowledgedBy: [], uploadedBy: hr.id },
    { companyId: cid, title: "Work From Home Policy", category: "policy", body: "Up to two WFH days a week with manager approval. Be reachable during core hours (11:00–17:00).", requiresAck: true, acknowledgedBy: [], uploadedBy: hr.id },
    ...(employee ? [{ companyId: cid, title: "Appointment Letter", category: "letter" as const, body: `Dear ${employee.name},\n\nWe are pleased to confirm your appointment with ${company.name}.`, userId: employee.id, requiresAck: false, acknowledgedBy: [], uploadedBy: hr.id }] : []),
  ]);

  if (!has("payroll") && !has("helpdesk")) return; // starter tenants stop here

  /* --------------------------- payroll ------------------------- */
  if (has("payroll")) {
    for (const offset of [2, 1]) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - offset);
      const month = monthKey(d);
      const total = daysInMonth(month).length;
      const run = repos.get("payrollRuns").create({
        companyId: cid, month, status: offset === 2 ? "paid" : "locked", employeeCount: 0, totalGross: 0, totalDeductions: 0, totalNet: 0,
        processedBy: hr.id, lockedBy: hr.id, lockedAt: new Date().toISOString(),
      });
      let g = 0, dd = 0, n = 0, count = 0;
      for (const u of users) {
        if (!u.annualCtc || (u.joiningDate && u.joiningDate > `${month}-31`)) continue;
        const calc = computeSalary(u.annualCtc, total, total);
        repos.get("payslips").create({ companyId: cid, runId: run.id, userId: u.id, month, payableDays: total, lopDays: 0, ...calc });
        g += calc.gross; dd += calc.totalDeductions; n += calc.net; count++;
      }
      repos.get("payrollRuns").update(run.id, { employeeCount: count, totalGross: g, totalDeductions: dd, totalNet: n });
    }
  }

  /* --------------------------- expenses ------------------------ */
  if (has("expenses")) {
    const claimers = users.filter((u) => u.role !== "hr_admin").slice(0, 6);
    repos.get("expenses").createMany(
      claimers.map((u, idx) => ({
        companyId: cid, userId: u.id,
        title: ["Client visit cab", "Team lunch", "Home internet", "Conference ticket", "Keyboard", "Hotel stay"][idx],
        category: (["travel", "meals", "internet", "training", "equipment", "travel"] as const)[idx],
        amount: [1450, 3200, 999, 8500, 2499, 6400][idx],
        date: shiftDays(t, -(idx * 3 + 2)),
        description: "",
        status: (["submitted", "approved", "reimbursed", "submitted", "rejected", "approved"] as const)[idx],
        approverId: u.managerId,
        reviewedBy: idx === 0 || idx === 3 ? undefined : u.managerId,
      })),
    );
  }

  /* ------------------------- performance ----------------------- */
  if (has("performance")) {
    const goalTitles = ["Ship the billing revamp", "Reduce support backlog by 30%", "Complete AWS certification", "Improve test coverage to 80%", "Close 10 enterprise deals"];
    repos.get("goals").createMany(
      users.slice(0, 10).map((u, idx) => {
        const progress = Math.floor(r() * 100);
        return {
          companyId: cid, userId: u.id, title: goalTitles[idx % goalTitles.length], description: "", dueDate: shiftDays(t, 20 + idx * 9),
          progress, weight: 1, status: progress >= 100 ? ("completed" as const) : progress < 30 ? ("at_risk" as const) : ("on_track" as const),
        };
      }),
    );
    const cycle = repos.get("reviewCycles").create({ companyId: cid, name: `H2 ${year} Review`, periodStart: `${year}-07-01`, periodEnd: `${year}-12-31`, status: "active" });
    repos.get("reviews").createMany(
      users.map((u, idx) => ({
        companyId: cid, cycleId: cycle.id, userId: u.id, reviewerId: u.managerId,
        ...(idx % 3 === 1 ? { selfRating: 4, selfComment: "Delivered my key projects on time and mentored a new joiner.", status: "pending_manager" as const } : { status: "pending_self" as const }),
      })),
    );
  }

  if (has("recognition")) {
    repos.get("praise").createMany([
      { companyId: cid, fromId: manager.id, toId: employee!.id, badge: "go_getter", message: "Fantastic job closing out the release under a tight deadline!", likes: [hr.id] },
      { companyId: cid, fromId: hr.id, toId: manager.id, badge: "leader", message: "Thank you for onboarding three new joiners so smoothly.", likes: [] },
      { companyId: cid, fromId: users[users.length - 1].id, toId: users[users.length - 2].id, badge: "team_player", message: "Always ready to help debug tricky issues.", likes: [] },
    ]);
  }

  /* ---------------------- onboarding & exit -------------------- */
  if (has("onboarding")) {
    const tasks = [
      ["Collect ID proof, PAN and bank details", "hr", true], ["Issue offer and appointment letters", "hr", true],
      ["Set up laptop and accounts", "it", false], ["Add to payroll", "finance", false],
      ["Introduce the team and assign a buddy", "manager", false], ["Read and acknowledge company policies", "employee", false],
    ] as const;
    repos.get("checklists").createMany(
      tasks.map(([title, owner, done], idx) => ({ companyId: cid, userId: joiner.id, kind: "onboarding" as const, title, owner, dueDate: shiftDays(t, idx - 2), done })),
    );
    const leaver = users[users.length - 6];
    repos.get("separations").create({ companyId: cid, userId: leaver.id, type: "resignation", noticeDate: shiftDays(t, -5), lastWorkingDay: shiftDays(t, 55), reason: "Pursuing higher studies", status: "pending" });
  }

  /* ---------------------------- assets ------------------------- */
  if (has("assets")) {
    const assets = [
      ["MacBook Pro 14", "laptop", 210000], ["Dell Latitude 7440", "laptop", 120000], ["Dell 27\" Monitor", "monitor", 28000],
      ["iPhone 15", "phone", 80000], ["ThinkPad X1 Carbon", "laptop", 160000], ["Ergonomic chair", "furniture", 18000],
    ] as const;
    repos.get("assets").createMany(
      assets.map(([name, type, value], idx) => ({
        companyId: cid, name, type, value, serialNo: `${company.slug.toUpperCase().slice(0, 3)}-${1000 + idx}`,
        status: idx < 3 ? ("assigned" as const) : idx === 5 ? ("repair" as const) : ("available" as const),
        assignedTo: idx < 3 ? users[[2, 3, 1][idx] % users.length].id : undefined,
        assignedAt: idx < 3 ? shiftDays(t, -100) : undefined,
      })),
    );
  }

  /* --------------------------- helpdesk ------------------------ */
  if (has("helpdesk")) {
    repos.get("tickets").createMany([
      { companyId: cid, raisedBy: employee!.id, category: "payroll", subject: "HRA not reflecting in payslip", description: "My rent receipts were submitted but HRA exemption is missing.", priority: "medium", status: "open", comments: [] },
      { companyId: cid, raisedBy: users[users.length - 2].id, category: "it", subject: "VPN keeps disconnecting", description: "VPN drops every 10 minutes since yesterday.", priority: "high", status: "in_progress", assigneeId: hr.id, comments: [{ authorId: hr.id, body: "Escalated to the network team.", at: new Date().toISOString() }] },
    ]);
  }

  /* --------------------------- hiring -------------------------- */
  if (has("recruitment")) {
    const jobs = repos.get("jobs").createMany([
      { companyId: cid, title: "Senior Frontend Engineer", departmentId: dept("ENG"), locationId: locs[0].id, employmentType: "full_time", openings: 2, status: "open", description: "React, TypeScript, design systems.", hiringManagerId: manager.id },
      { companyId: cid, title: "Account Executive", departmentId: dept("SAL"), locationId: locs[locs.length - 1].id, employmentType: "full_time", openings: 1, status: "open", description: "B2B SaaS sales.", hiringManagerId: users.find((u) => u.email.startsWith("sales"))?.id },
    ]);
    const names = ["Aditi Joshi", "Rahul Bhat", "Sneha Pillai", "Karan Malhotra", "Ira Sen", "Yusuf Sheikh", "Megha Rao"];
    const stages = ["applied", "screening", "interview", "offer", "interview", "applied", "rejected"] as const;
    repos.get("candidates").createMany(
      names.map((name, idx) => ({
        companyId: cid, jobId: jobs[idx % 2].id, name, email: `${name.toLowerCase().replace(" ", ".")}@mail.test`, phone: "+91 98000 0000" + idx,
        source: pick(["careers_page", "referral", "linkedin", "agency"] as const), stage: stages[idx], rating: idx % 3 === 0 ? 4 : undefined,
        expectedCtc: 1_200_000 + idx * 150_000,
      })),
    );
  }

  /* --------------------- projects & timesheets ----------------- */
  if (has("timesheets")) {
    const team: ID[] = users.filter((u) => u.managerId === manager.id || u.id === manager.id).map((u) => u.id);
    const projects = repos.get("projects").createMany([
      { companyId: cid, name: "Billing Revamp", code: "BILL", client: "Internal", status: "active", memberIds: team, billable: false },
      { companyId: cid, name: "Globex Mobile App", code: "GLBX", client: "Globex Corp", status: "active", memberIds: team, billable: true },
    ]);
    const entries = [];
    for (let d = 1; d <= 6; d++) {
      const date = shiftDays(t, -d);
      if (!company.settings.workWeek.includes(weekday(date))) continue;
      for (const uid of team.slice(0, 4)) {
        entries.push({
          companyId: cid, userId: uid, projectId: projects[d % 2].id, date, hours: 4 + Math.floor(r() * 5), note: "Feature work",
          status: d > 3 ? ("approved" as const) : uid === employee!.id ? ("draft" as const) : ("submitted" as const),
        });
      }
    }
    repos.get("timesheets").createMany(entries);
  }

  /* --------------------------- audit --------------------------- */
  repos.get("audit").createMany([
    { companyId: cid, actorId: hr.id, action: "payroll.lock", entity: "payrollRuns", details: "Locked last month's payroll" },
    { companyId: cid, actorId: hr.id, action: "employee.sensitive", entity: "users", details: `Changed annualCtc for ${employee?.name}` },
  ]);
  repos.get("notifications").createMany([
    { companyId: cid, userId: manager.id, title: "Leave request", body: `${employee?.name} applied for 2 day(s) of Casual Leave`, link: "/app/leave", read: false },
    { companyId: cid, userId: employee!.id, title: "Payslip available", body: "Your payslip for last month is ready", link: "/app/payroll", read: false },
  ]);
}
