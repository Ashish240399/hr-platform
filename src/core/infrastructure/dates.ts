import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { ISODate } from "../domain/types";

export const toISODate = (d: Date): ISODate => format(d, "yyyy-MM-dd");
export const today = (): ISODate => toISODate(new Date());
export const monthKey = (d: Date | ISODate): string =>
  typeof d === "string" ? d.slice(0, 7) : format(d, "yyyy-MM");
export const parse = (d: ISODate) => parseISO(d);
export const shiftDays = (d: ISODate, n: number): ISODate => toISODate(addDays(parseISO(d), n));
export const daysBetween = (from: ISODate, to: ISODate) =>
  differenceInCalendarDays(parseISO(to), parseISO(from));

export function eachDay(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  const n = daysBetween(from, to);
  for (let i = 0; i <= n; i++) out.push(shiftDays(from, i));
  return out;
}

export function daysInMonth(month: string): ISODate[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return eachDay(`${month}-01`, `${month}-${String(last).padStart(2, "0")}`);
}

export const weekday = (d: ISODate) => parseISO(d).getDay();

export function minutesBetween(start: string, end: string): number {
  const [h1, m1] = start.split(":").map(Number);
  const [h2, m2] = end.split(":").map(Number);
  return Math.max(0, h2 * 60 + m2 - (h1 * 60 + m1));
}

export const nowTime = (): string => format(new Date(), "HH:mm");

export function formatDate(d?: string, pattern = "d MMM yyyy"): string {
  if (!d) return "—";
  try {
    return format(parseISO(d), pattern);
  } catch {
    return d;
  }
}

export function formatMonth(month: string): string {
  return formatDate(`${month}-01`, "MMMM yyyy");
}
