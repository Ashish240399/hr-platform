"use client";

import * as React from "react";
import { DarkThemePicker } from "@/components/layout/theme-toggle";
import { PageHeader, Section } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { api } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";

export default function AccountPage() {
  const { user, impersonator } = useApp();
  const run = useAction();
  const [cur, setCur] = React.useState("");
  const [next, setNext] = React.useState("");
  if (!user) return null;
  return (
    <>
      <PageHeader title="Account" description={`${user.email} · ${ROLE_LABELS[user.role]}`} />
      <Section title="Change password" className="max-w-lg">
        <form className="space-y-4 p-4" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => api.auth.changePassword(cur, next), "Password changed")) !== undefined) { setCur(""); setNext(""); } }}>
          {impersonator && <p className="text-sm text-warning">Not available during support access.</p>}
          <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
          <Button type="submit" disabled={!!impersonator}>Update password</Button>
        </form>
      </Section>
      <Section title="Appearance" className="mt-6 max-w-lg">
        <div className="space-y-3 p-4">
          <p className="text-sm text-muted-foreground">Choose a color theme for dark mode.</p>
          <DarkThemePicker />
        </div>
      </Section>
    </>
  );
}
