"use client";

import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ApproveButtons({ onApprove, onReject }: { onApprove: () => unknown; onReject: () => unknown }) {
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="success" onClick={onApprove}><Check /> Approve</Button>
      <Button size="sm" variant="outline" onClick={onReject}><X /> Reject</Button>
    </div>
  );
}
