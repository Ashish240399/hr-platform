/** Demo sign-in personas. Dependency-free so the login page can import it. */
export const DEMO_PASSWORD = "demo1234";

export const DEMO_PERSONAS = [
  { email: "owner@peoplix.app", label: "Platform owner", description: "Onboard companies, edit plans, toggle modules" },
  { email: "hr@acme.test", label: "HR admin · Acme", description: "Enterprise plan, every module" },
  { email: "manager@acme.test", label: "Manager · Acme", description: "Approve leave, reviews, timesheets" },
  { email: "employee@acme.test", label: "Employee · Acme", description: "Self-service: clock in, leave, payslips" },
  { email: "finance@acme.test", label: "Finance · Acme", description: "Payroll runs and reimbursements" },
  { email: "recruiter@acme.test", label: "Recruiter · Acme", description: "Openings and candidate pipeline" },
  { email: "hr@brightside.test", label: "HR admin · Brightside", description: "Growth plan (no hiring, no analytics)" },
  { email: "hr@nimbus.test", label: "HR admin · Nimbus", description: "Starter plan on trial" },
] as const;
