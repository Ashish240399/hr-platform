"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AuthCard } from "@/components/layout/auth-card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/utils";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = React.useState("");

  if (!token)
    return (
      <AuthCard title="Invalid link" description="This reset link is missing its token.">
        <Link href="/forgot-password" className="text-sm text-primary hover:underline">Request a new link</Link>
      </AuthCard>
    );
  if (state === "done")
    return (
      <AuthCard title="Password updated" description="You can now sign in with your new password. Other devices were signed out.">
        <Link href="/login"><Button className="w-full">Sign in</Button></Link>
      </AuthCard>
    );

  return (
    <AuthCard title="Choose a new password" description="At least 8 characters.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          if (next !== confirm) return setError("Passwords do not match");
          setState("busy");
          try {
            await api.auth.resetPassword(token, next);
            setState("done");
          } catch (err) {
            setError(errorMessage(err));
            setState("idle");
          }
        }}
      >
        <Field label="New password"><Input type="password" autoComplete="new-password" minLength={8} required value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="Confirm password"><Input type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" className="w-full" disabled={state === "busy" || next.length < 8}>{state === "busy" ? "Saving…" : "Set password"}</Button>
      </form>
    </AuthCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <React.Suspense fallback={null}>
      <ResetForm />
    </React.Suspense>
  );
}
