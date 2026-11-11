"use client";

import * as React from "react";
import { AuthCard } from "@/components/layout/auth-card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/utils";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [state, setState] = React.useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = React.useState("");

  if (state === "sent")
    return (
      <AuthCard title="Check your email" description={`If an account exists for ${email}, we sent a link to reset the password. It works for 30 minutes.`}>
        <p className="text-sm text-muted-foreground">Didn&apos;t get it? Check spam, or ask your HR team to issue a temporary password.</p>
      </AuthCard>
    );

  return (
    <AuthCard title="Forgot your password?" description="Enter your work email and we will send you a reset link.">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setState("busy");
          try {
            await api.auth.requestPasswordReset(email);
            setState("sent");
          } catch (err) {
            setError(errorMessage(err));
            setState("idle");
          }
        }}
      >
        <Field label="Email"><Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <Button type="submit" className="w-full" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Send reset link"}</Button>
      </form>
    </AuthCard>
  );
}
