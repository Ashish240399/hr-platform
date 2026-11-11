"use client";

import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ApproveButtons({
  onApprove,
  onReject,
  approveLabel = "Approve",
  rejectLabel = "Reject",
}: {
  onApprove: () => unknown;
  onReject: () => unknown;
  approveLabel?: string;
  rejectLabel?: string;
}) {
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="success" onClick={onApprove}><Check /> {approveLabel}</Button>
      <Button size="sm" variant="outline" onClick={onReject}><X /> {rejectLabel}</Button>
    </div>
  );
}
