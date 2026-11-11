# Peoplix HR — modular, multi-tenant HRMS

A Keka-style HR & payroll SaaS built on the same architecture as Campusly.
One deployment serves many companies (tenants). The **platform owner**
(super admin) onboards companies, assigns a **plan**, and switches individual
**modules** on or off. Employees only see the modules their company bought and
their role may use.

## Product demo

**Live demo:** https://hr-platform-mauve-zeta.vercel.app → pick a persona under **Quick demo personas** (password `demo1234`, no sign-up needed).

[![Peoplix demo video](docs/demo/demo-preview.jpg)](docs/demo/Peoplix-Demo-All-Roles.mp4)

- **Videos:** [all roles](docs/demo/Peoplix-Demo-All-Roles.mp4) (6 min), or one role at a time: [HR admin](docs/demo/Peoplix-Demo-1-HR-Admin.mp4), [manager](docs/demo/Peoplix-Demo-2-Manager.mp4), [employee](docs/demo/Peoplix-Demo-3-Employee.mp4), [finance](docs/demo/Peoplix-Demo-4-Finance.mp4), [recruiter](docs/demo/Peoplix-Demo-5-Recruiter.mp4), [platform owner](docs/demo/Peoplix-Demo-6-Platform-Owner.mp4)
- **Usage guide (PDF):** [Peoplix-Usage-Guide.pdf](docs/demo/Peoplix-Usage-Guide.pdf), with click-by-click steps for every role, such as adding an employee, approving leave, running payroll and onboarding a company

More details in [`docs/demo`](docs/demo/README.md).

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:4000 → **Sign in / demo** → pick a persona. Every demo
account uses the password `demo1234`. Data is stored in the browser
on the server: in `.data/peoplix-db.json` by default, or in MongoDB once
`MONGODB_URI` is set (see [Database](#database)). **Reset demo data** on the
sign-in page restores it.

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

## Mobile and web

Below the `lg` breakpoint (1024px) the workspace switches to a phone layout
(`src/components/layout/mobile-shell.tsx`): an app bar, a role-based bottom tab
bar and a **More** sheet. Phones carry self-service and on-the-go approvals;
set-up, bulk admin and analysis stay on the web. The split lives in
`src/config/mobile.ts`.

| On mobile | Web only |
|---|---|
| Home, Attendance (clock in/out, regularize, team register, approvals) | Organization, Projects & Timesheets |
| Leave (apply, approvals, comp-off, team calendar, holidays) | Performance, Hiring, Onboarding & Exit |
| Payroll: my payslips, tax declarations, loans | Payroll runs, full & final settlements |
| Expenses (submit, approve), People directory and profiles | Employee import/add/export, Assets |
| Announcements, Recognition, Documents (read, acknowledge, sign), Helpdesk | Leave types, shifts, letter templates, document authoring, Analytics, Audit log, Company settings |

Opening a web-only page on a phone shows a "available on the web app" notice.
Service-level permissions are unchanged: this is a UI split, not an access rule.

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
Browser  (Next.js 16 App Router, React 19, Tailwind v4)
  │  useApp · useLiveQuery · useAction
  │  api.leave.apply(...)        src/lib/api/client.ts  (typed from the contract)
  ▼  HTTP  GET queries / POST commands, HTTP-only signed session cookie
/api/v1/[[...path]]              src/app/api/v1/[[...path]]/route.ts
  ▼
ApiApplication (src/server)      routing · session cookie · CSRF checks ·
  │                              error → status mapping · secret stripping
  │  ApiRouter → Controller ─┬─ ServiceController (one per resource, allow-list
  │                          │  from src/api/contract.ts)
  │                          ├─ SessionController   GET /api/v1/session
  │                          └─ SystemController    health · demo reset
  ▼
UnitOfWork  ← loads a snapshot, tracks changes, commits only changed documents
  │           (nothing is written if the request throws)
  ▼
ServiceContainer (src/core)      Auth, Platform, Employee, Organization, Attendance,
  │                              Leave, Timesheet, Payroll, Expense, Performance,
  │                              Recognition, Recruitment, Lifecycle, Announcement,
  │                              Document, Helpdesk, Asset, Analytics, Audit
  │                              (zod validation, plan/role gate, tenant scoping)
  ▼
DatabaseDriver  ← JsonFileDriver (default) · MongoDriver (MONGODB_URI) · MemoryDriver (tests)
```

* `TenantService` stamps every write with the caller's `companyId` and filters
  every read by it, so requests cannot leak data across tenants.
* The tenant, user and role always come from the signed session cookie, never
  from the request body.
* `src/core` is framework-free; tests run the services directly, the server
  runs them per request.
* After every successful command the client bumps a change feed (shared across
  tabs via `BroadcastChannel`), so every `useLiveQuery` refetches.

## API

`GET /api/v1` lists every endpoint. Each one is `/api/v1/{resource}/{action}`:

| Kind | Method | Arguments | Example |
|---|---|---|---|
| Query | `GET` | `?args=` JSON array (URL-encoded) | `GET /api/v1/leave/balances` |
| Command | `POST` | body `{"args": [...]}`, `Content-Type: application/json` | `POST /api/v1/leave/apply` `{"args":[{"leaveTypeId":"…","from":"2026-12-01","to":"2026-12-02","reason":"Trip"}]}` |

Arguments are the service method's positional parameters. Responses are
`{"data": …}` or `{"error": {"code", "message"}}` with status 400 (validation),
401 (sign in), 403 (forbidden / not in plan), 404, 405 (wrong method), 409
(conflict) or 422 (seat limit). Passwords are never returned.

```bash
curl -c jar -H 'content-type: application/json' \
  -d '{"args":["hr@acme.test","demo1234"]}' localhost:4000/api/v1/auth/login
curl -b jar localhost:4000/api/v1/session
curl -b jar localhost:4000/api/v1/employees/directory
```

### Pagination

Every query that returns a list can be paged by adding these params; without
them it returns the full array as before.

| Param | Meaning |
|---|---|
| `page` | 1-based page number (a page past the end returns the last page) |
| `pageSize` | 1–100, default 10 |
| `q` | case-insensitive text search |
| `searchIn` | comma-separated fields `q` looks at (default: every text field except ids) |
| `filter` | JSON: `{"status":"open"}`, `{"status":["open","in_progress"]}`, `{"userId":{"not":"u1"}}` |
| `sort` | `field:asc` or `field:desc` |

The response is `{"data": {"items", "total", "page", "pageSize", "totalPages"}}`.
Paging runs after the service applied its access rules, on the serialized
result, so it never sees fields that are stripped from responses.

```bash
curl -b jar 'localhost:4000/api/v1/employees/directory?page=2&pageSize=20&q=menon&searchIn=name,email'
```

In the browser, `api.paged.<resource>.<query>(pageRequest, ...args)` returns a
`Page`; `usePagedQuery` (`src/hooks/use-pagination.ts`) wraps it with page
state, and `<DataPagination>` / `<Paginated>`
(`src/components/shared/data-pagination.tsx`) render the shadcn pagination
bar ([`src/components/ui/pagination.tsx`](src/components/ui/pagination.tsx)).
The main lists (employees, audit log, helpdesk, announcements, recognition,
platform companies) are paged on the server; lists a page assembles from
several queries are paged in the browser with `<Paginated>`.

To expose a new service method, add its name to `queries` or `commands` in
[`src/api/contract.ts`](src/api/contract.ts). The server route and the typed
`api.*` client function follow automatically, and TypeScript rejects names
that are not real methods.

Besides the service resources, a few dedicated controllers exist:

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/files/upload` (multipart: `file`, `purpose`, `subjectUserId?`) | Profile photos, receipts, documents, resumes. Type, size and content are checked. |
| `GET /api/v1/files/download?args=["id", true]` | Streams a file after the access check (`true` = view inline). |
| `GET /api/v1/exports/download?args=["dataset", {params}, "csv"]` | CSV exports: employees, attendance, leave, balances, payroll register, bank advice, PF/ESI/PT, Form 16 summary, expenses, timesheets, assets, helpdesk, audit. |
| `GET /api/v1/public/jobs?args=["company-slug"]`, `POST /api/v1/public/apply` | Careers site (`/careers/<slug>`), no sign-in, rate-limited. |
| `GET /api/v1/system/cron` (Bearer `CRON_SECRET`) | Daily jobs: probation, birthday, anniversary, interview, comp-off and trial reminders; retries failed emails. |
| `GET /api/v1/system/outbox` | Development only: the emails the console mailer "sent" (click reset links here). |

## Pluggable providers

Each external service sits behind an interface with a working local
implementation and an AWS class ready to fill in:

| Concern | Interface | Works today | Fill in later |
|---|---|---|---|
| File storage | `FileStorage` (`src/server/providers/storage`) | `LocalDiskStorage` (`.data/uploads`) | `S3Storage` — set `STORAGE_DRIVER=s3` |
| Email | `Mailer` (`src/server/providers/email`) | `ConsoleMailer` (server log) | `SesMailer` — set `EMAIL_PROVIDER=ses` |
| Export | `Exporter` (`src/server/providers/export`) | `CsvExporter` | `XlsxExporter` (optional; CSV opens in Excel) |

Emails use a transactional outbox: services queue them in the same unit of
work as the data change, they are sent only after the commit, sent messages
are deleted, and failures are retried by the daily cron. Each stub's
docstring shows the exact SDK calls to add.

## Database

| Setting | Backend |
|---|---|
| nothing | JSON file at `.data/peoplix-db.json` (git-ignored) |
| `MONGODB_URI` (and optional `MONGODB_DB`) | MongoDB: one collection per entity, `id` stored as `_id`, meta in `_meta` |
| `DATABASE_DRIVER=memory` | In-memory, lost on restart |

Copy `.env.example` to `.env.local`, set `MONGODB_URI` and restart. On the
first request against an empty database the demo data is seeded. Set
`SESSION_SECRET` in production.

Requests are serialized per server process and each one loads the data it
needs as a snapshot. That is fine for one instance at demo scale. Before
running several instances or large tenants, move to per-collection queries in
MongoDB and use transactions in place of the in-process lock.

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

Passwords are scrypt-hashed, sessions are signed HTTP-only cookies that a
password change revokes, and sign-in / reset / public applications are
rate-limited per server process. Payroll and tax rules (PF, ESI, PT, TDS under
both regimes, gratuity) are simplified illustrations; have them reviewed by a
payroll professional before paying real salaries. Field-level encryption of
PAN / Aadhaar / bank details, 2FA and SSO are not implemented yet.
