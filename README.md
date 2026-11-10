# Peoplix HR — modular, multi-tenant HRMS

A Keka-style HR & payroll SaaS built on the same architecture as Campusly.
One deployment serves many companies (tenants). The **platform owner**
(super admin) onboards companies, assigns a **plan**, and switches individual
**modules** on or off. Employees only see the modules their company bought and
their role may use.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000 → **Sign in / demo** → pick a persona. Every demo
account uses the password `demo1234`. Data is stored in the browser
(`localStorage`); **Reset demo data** on the sign-in page restores it.

| Persona | Email | What to try |
|---|---|---|
| Platform owner | `owner@peoplix.app` | Onboard a company, edit plans in the matrix, grant add-ons, suspend, open a workspace as its HR admin |
| HR admin · Acme (Enterprise) | `hr@acme.test` | Every module, settings, audit log |
| Manager · Acme | `manager@acme.test` | Approve leave, regularizations, timesheets, write reviews |
| Employee · Acme | `employee@acme.test` | Clock in, apply leave, payslips, claims, resign |
| Finance · Acme | `finance@acme.test` | Run, lock and pay payroll; reimburse claims |
| Recruiter · Acme | `recruiter@acme.test` | Pipeline, hire a candidate into an employee |
| HR admin · Brightside (Growth) | `hr@brightside.test` | No hiring / analytics / timesheets (plan-gated) |
| HR admin · Nimbus (Starter, trial) | `hr@nimbus.test` | Core HR, attendance, leave only |

## How plans and modules work

* **Module catalog** (`src/core/modules/catalog.ts`) declares 18 modules once:
  category, roles allowed, requirements (e.g. Payroll needs Attendance + Leave)
  and features. Navigation, route guards, service checks and the platform UI
  are all derived from it.
* **Plans** (Starter, Growth, Enterprise — editable, and you can add your own)
  list the modules they include, a per-employee price and a seat limit. The
  platform owner edits them in **Platform → Plans & pricing**; every company on
  the plan changes immediately.
* **Per company**, the platform owner can switch plan modules off, or switch
  on a module **outside** the plan, which is recorded as a paid **add-on**.
* What a company actually gets is
  `(enabled modules ∩ plan modules) ∪ add-ons ∪ core`, minus any module whose
  requirement is unavailable. Downgrading a plan removes modules instantly;
  upgrading switches newly included modules on. Seat limits are enforced when
  adding employees, hiring, and changing plans.
* The check runs in **every service method** (`ServiceContext.requireModule`),
  not just in the UI.

## Modules

| Area | Module | Starter | Growth | Enterprise |
|---|---|:-:|:-:|:-:|
| Core HR | Home, Employees (directory, profiles, temp-password invites), Organization (departments, designations, locations, org chart) | ✓ | ✓ | ✓ |
| Time | Attendance (web clock-in, late/half-day rules, regularization, team register) | ✓ | ✓ | ✓ |
| Time | Leave (types, balances, approvals, holiday calendar) | ✓ | ✓ | ✓ |
| Time | Projects & Timesheets | | | ✓ |
| Money | Payroll (CTC breakdown, LOP from unpaid leave, PF/PT/TDS, process → lock & publish → paid, unlock with reason) | | ✓ | ✓ |
| Money | Expenses (claim → manager approval → finance reimbursement) | | ✓ | ✓ |
| Talent | Performance (goals, review cycles, self + manager review, publish & lock) | | ✓ | ✓ |
| Talent | Recognition (praise wall, badges, leaderboard) | | ✓ | ✓ |
| Talent | Hiring / ATS (openings, kanban pipeline, convert hire to employee) | | | ✓ |
| Talent | Onboarding & Exit (checklists, resignation workflow, exit blocked until tasks done and assets returned) | | ✓ | ✓ |
| Workplace | Announcements (audience, pinning, acknowledgements) | ✓ | ✓ | ✓ |
| Workplace | Documents (policies, employee letters, acknowledgements) | ✓ | ✓ | ✓ |
| Workplace | Helpdesk (tickets, assignment, comments) | | ✓ | ✓ |
| Workplace | Assets (inventory, assign/return, repair) | | ✓ | ✓ |
| Insights | HR Analytics, Audit log | | | ✓ |

## Roles and access

| Role | Scope |
|---|---|
| `super_admin` | Platform: plans, companies, modules, support sign-in |
| `hr_admin` | Whole company |
| `manager` | Self + reporting tree (direct and indirect reports) |
| `finance` | Payroll and expenses for the company; otherwise self |
| `recruiter` | Hiring; otherwise self |
| `employee` | Self-service |

Record scoping lives in `AccessPolicy` (`src/core/services/access.ts`).
Salary, bank and PAN fields are redacted for everyone except HR, finance and
the employee themselves. Sensitive changes are written to the audit log.

## Architecture

```
UI (Next.js 16 App Router, React 19, Tailwind v4)
  │  useApp · useLiveQuery · useAction
  ▼
ServiceContainer (src/core/container.ts — the only place that picks storage)
  │  Auth, Platform, Employee, Organization, Attendance, Leave, Timesheet,
  │  Payroll, Expense, Performance, Recognition, Recruitment, Lifecycle,
  │  Announcement, Document, Helpdesk, Asset, Analytics, Audit
  │  (zod validation, plan/role gate, tenant scoping, events)
  ▼
IRepository<T>  ← KeyValueRepository → localStorage (demo) / memory (tests)
                  (next: MongoRepository or SQL behind route handlers)
```

* `TenantService` stamps every write with the caller's `companyId` and filters
  every read by it, so pages cannot leak data across tenants.
* `src/core` is framework-free; the same services can run on the server.
* `EventBus` + `useLiveQuery` refresh every screen after any mutation.

See [`docs/PRODUCT_PLAN.md`](docs/PRODUCT_PLAN.md) for the roadmap
(server-side auth, database, file storage, notifications, statutory payroll).

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Vitest: catalog rules, platform packaging, tenant isolation, leave, attendance, payroll, hiring, exit |

## Demo limitations

This is the phase-1 interactive build: authentication and data live in the
browser, passwords are not hashed, and payroll tax rules are simplified
(illustrative TDS estimate). Do not use it with real employee data until the
phase-2 server backend is in place.
