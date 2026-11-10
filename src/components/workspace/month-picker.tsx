"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMonth } from "@/core/infrastructure/dates";

export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function MonthPicker({ value, onChange, max }: { value: string; onChange: (m: string) => void; max?: string }) {
  return (
    <div className="flex items-center gap-1">
      <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => onChange(shiftMonth(value, -1))}><ChevronLeft /></Button>
      <span className="min-w-32 text-center text-sm font-medium">{formatMonth(value)}</span>
      <Button variant="outline" size="icon" aria-label="Next month" disabled={!!max && value >= max} onClick={() => onChange(shiftMonth(value, 1))}><ChevronRight /></Button>
    </div>
  );
}
