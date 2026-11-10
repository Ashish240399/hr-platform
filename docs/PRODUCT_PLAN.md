# Peoplix HR — product & technical plan

Built on the Campusly blueprint (see its technical reference, section 13:
"Blueprint for an HRMS"). Campusly concepts map as follows:

| Campusly | Peoplix |
|---|---|
| Institution (tenant) | Company |
| `super_admin` | Platform owner |
| `admin` | HR admin |
| `teacher` (scoped to classes) | Manager (scoped to reporting tree) |
| `student` | Employee |
| — | Finance, Recruiter (specialised roles) |
| Classes / subjects | Departments / designations / locations |
| Attendance register | Per-employee clock-in + regularization |
| Mark corrections + publish/lock | Payroll lock/unlock with reason; review publish & lock |
| Fees & invoices | Payroll runs & payslips; expense claims |
| Admissions pipeline | Hiring pipeline |
| Library copies issue/return | Asset assign/return |
| Portfolio | Recognition wall |

## 1. Market reference (Keka and peers)

Keka groups its product as Core HR, Leave, Attendance, Payroll, Expenses,
Performance (goals, reviews, 1:1s), Hiring (ATS), PSA (projects &
timesheets), Engage (praise, announcements, surveys), Helpdesk, Assets and
Analytics, with employee self-service on web and mobile. Peoplix mirrors this
grouping as modules that can be sold individually.

## 2. Packaging

* Modules declare roles and requirements; plans declare modules, price per
  employee and seat limit; companies get `(enabled ∩ plan) ∪ add-ons ∪ core`.
* The platform owner edits plans at any time (matrix editor), creates custom
  plans, grants per-company add-ons, suspends or deletes tenants, and opens a
  tenant workspace as its HR admin for support (bannered and audit-attributed).
* Templates (Startup, IT/Services, Manufacturing/Retail, Enterprise, Custom)
  pre-select modules and a recommended plan during onboarding.

## 3. Roadmap

### Phase 1 — interactive demo ✅ (this repo)
* 18 modules, 6 roles, 3 seeded tenants on three plans.
* Platform console: overview & MRR, onboarding wizard, plan matrix, add-ons,
  impersonation, suspension, cascade delete.
* Business rules: leave balances and overlap checks, working-day counting
  (weekly offs + holidays), late/half-day derivation, payroll with LOP,
  PF/PT/estimated TDS, lock & publish, review cycles, hire → employee,
  resignation → exit checklist → deactivation.
* Mobile-first UI, dark mode, PWA manifest. Unit tests for the core.

### Phase 2 — real backend
1. MongoDB or PostgreSQL repository implementing `IRepository`; move services
   behind authenticated route handlers (`/api/v1/{collection}` + action
   endpoints) exactly as Campusly does.
2. Server sessions (HttpOnly cookie), scrypt password hashing, rate limits,
   origin checks; temporary passwords encrypted at rest and expiring.
3. Field-level encryption for CTC, bank account and PAN.
4. File storage (Vercel Blob / S3) for receipts, documents, photos.
5. Scheduled jobs: leave accrual and carry-forward, trial expiry, reminders.

### Phase 3 — scale
* Statutory payroll per country (India: PF/ESI/PT/LWF/TDS regimes, Form 16),
  bank transfer files, accounting export.
* Multi-level approval chains with delegation and escalation.
* Email / push / WhatsApp notifications; biometric device and geo-fenced
  attendance; shift rosters.
* SSO (SAML/OIDC), MFA, custom domains and branding per tenant.
* Usage-based billing and invoices for tenants; payment gateway.
* Native apps reusing `src/core`.
