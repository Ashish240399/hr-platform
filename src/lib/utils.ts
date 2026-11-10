import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function money(n: number | undefined, currency = "INR") {
  if (n === undefined || Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function compactMoney(n: number, currency = "INR") {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function initials(name = "") {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export function humanize(s = "") {
  return s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export const ROLE_LABELS: Record<string, string> = {
  super_admin: "Platform owner",
  hr_admin: "HR admin",
  manager: "Manager",
  employee: "Employee",
  finance: "Finance",
  recruiter: "Recruiter",
};

export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : "Something went wrong";
}
