import {
  Award, BarChart3, Briefcase, CalendarDays, Clock, FileText, Headphones, Home, Laptop, Megaphone,
  Network, Receipt, ScrollText, Target, Timer, UserPlus, Users, Wallet, type LucideIcon,
} from "lucide-react";
import type { ModuleId } from "@/core/domain/types";

export const MODULE_UI: Record<ModuleId, { icon: LucideIcon; href: string; color: string }> = {
  dashboard: { icon: Home, href: "/app", color: "#6366f1" },
  employees: { icon: Users, href: "/app/employees", color: "#0ea5e9" },
  organization: { icon: Network, href: "/app/organization", color: "#14b8a6" },
  attendance: { icon: Clock, href: "/app/attendance", color: "#10b981" },
  leave: { icon: CalendarDays, href: "/app/leave", color: "#f59e0b" },
  timesheets: { icon: Timer, href: "/app/timesheets", color: "#8b5cf6" },
  payroll: { icon: Wallet, href: "/app/payroll", color: "#22c55e" },
  expenses: { icon: Receipt, href: "/app/expenses", color: "#f97316" },
  performance: { icon: Target, href: "/app/performance", color: "#ec4899" },
  recognition: { icon: Award, href: "/app/recognition", color: "#eab308" },
  recruitment: { icon: Briefcase, href: "/app/recruitment", color: "#3b82f6" },
  onboarding: { icon: UserPlus, href: "/app/onboarding", color: "#06b6d4" },
  announcements: { icon: Megaphone, href: "/app/announcements", color: "#ef4444" },
  documents: { icon: FileText, href: "/app/documents", color: "#64748b" },
  helpdesk: { icon: Headphones, href: "/app/helpdesk", color: "#a855f7" },
  assets: { icon: Laptop, href: "/app/assets", color: "#0891b2" },
  analytics: { icon: BarChart3, href: "/app/analytics", color: "#4f46e5" },
  audit: { icon: ScrollText, href: "/app/audit", color: "#475569" },
};

/** Order of the phone bottom tab bar per role (first four available are shown). */
export const TAB_PRIORITY: Record<string, ModuleId[]> = {
  hr_admin: ["dashboard", "employees", "leave", "payroll", "attendance"],
  manager: ["dashboard", "leave", "attendance", "performance", "employees"],
  finance: ["dashboard", "payroll", "expenses", "leave", "attendance"],
  recruiter: ["dashboard", "recruitment", "leave", "attendance", "employees"],
  employee: ["dashboard", "attendance", "leave", "payroll", "employees"],
};
