"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { BRAND } from "@/config/brand";
import { DEMO_PASSWORD, DEMO_PERSONAS } from "@/core/seed/personas";
import { api, apiClient } from "@/lib/api/client";
import { errorMessage } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { useToast } from "@/providers/toast";

export default function LoginPage() {
  const { user } = useApp();
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (user) router.replace(user.role === "super_admin" ? "/platform" : "/app");
  }, [user, router]);

  const signIn = async (e: string, p: string) => {
    setError("");
    setBusy(true);
    try {
      await api.auth.login(e, p);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid min-h-dvh max-w-5xl items-center gap-8 px-4 py-10 md:grid-cols-2">
      <div>
        <Link href="/" className="mb-6 flex items-center gap-2 font-semibold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">P</span>
          {BRAND.name}
        </Link>
        <Card className="p-6">
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Use your work email.</p>
          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              signIn(email, password);
            }}
          >
            <Field label="Email"><Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
            {error && <p className="text-sm text-danger" role="alert">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
            <p className="text-center text-sm"><Link href="/forgot-password" className="text-primary hover:underline">Forgot password?</Link></p>
          </form>
        </Card>
      </div>
      <div>
        <h2 className="text-sm font-semibold">Quick demo personas</h2>
        <p className="mb-3 text-sm text-muted-foreground">Password for all: <code className="rounded bg-muted px-1">{DEMO_PASSWORD}</code>. Data is stored on the server.</p>
        <div className="grid gap-2">
          {DEMO_PERSONAS.map((p) => (
            <button
              key={p.email}
              onClick={() => signIn(p.email, DEMO_PASSWORD)}
              disabled={busy}
              className="rounded-xl border bg-card px-4 py-3 text-left transition hover:border-primary hover:bg-accent/40"
            >
              <span className="block text-sm font-medium">{p.label}</span>
              <span className="block text-xs text-muted-foreground">{p.description} · {p.email}</span>
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-3"
          onClick={async () => {
            try {
              await apiClient.resetDemo();
              toast("success", "Demo data has been reset");
            } catch (err) {
              toast("error", errorMessage(err));
            }
          }}
        >
          <RotateCcw /> Reset demo data
        </Button>
      </div>
    </div>
  );
}
