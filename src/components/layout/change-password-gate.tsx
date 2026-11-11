"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { api } from "@/lib/api/client";
import { useApp } from "@/providers/app-provider";

/** Forces people signing in with a temporary password to choose their own. */
export function ChangePasswordGate() {
  const { user, impersonator } = useApp();
  const run = useAction();
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  if (!user?.mustChangePassword || impersonator) return null;
  return (
    <Dialog
      open
      onClose={() => {}}
      title="Choose a new password"
      description="You signed in with a temporary password. Set your own to continue."
      footer={
        <Button
          disabled={next.length < 8 || next !== confirm}
          onClick={() => run(() => api.auth.setInitialPassword(next), "Password updated")}
        >
          Save password
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label="New password" hint="At least 8 characters"><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Confirm password"><Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>
        {confirm && next !== confirm && <p className="text-xs text-danger">Passwords do not match</p>}
      </div>
    </Dialog>
  );
}
