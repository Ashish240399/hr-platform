"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { DarkThemePicker } from "@/components/layout/theme-toggle";
import { ConfirmButton, PageHeader, Section } from "@/components/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { useAction } from "@/hooks/use-action";
import { useLiveQuery } from "@/hooks/use-live-query";
import { usePeople } from "@/hooks/use-people";
import { formatDate, shiftDays, today } from "@/core/infrastructure/dates";
import { api } from "@/lib/api/client";
import { ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";

export default function AccountPage() {
  const { user, impersonator } = useApp();
  const router = useRouter();
  const people = usePeople();
  const run = useAction();
  const [cur, setCur] = React.useState("");
  const [next, setNext] = React.useState("");
  const [delegate, setDelegate] = React.useState({ toUserId: "", from: today(), to: shiftDays(today(), 7) });
  const { data: approver } = useLiveQuery(() => api.employees.isManagerOfAnyone(), [user?.id]);
  if (!user) return null;
  const delegation = user.delegation;

  return (
    <>
      <PageHeader title="Account" description={`${user.email} · ${ROLE_LABELS[user.role]}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Change password">
          <form className="space-y-4 p-4" onSubmit={async (e) => { e.preventDefault(); if ((await run(() => api.auth.changePassword(cur, next), "Password changed. Other devices were signed out.")) !== undefined) { setCur(""); setNext(""); } }}>
            {impersonator && <p className="text-sm text-warning">Not available during support access.</p>}
            <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
            <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
            <Button type="submit" disabled={!!impersonator || next.length < 8}>Update password</Button>
          </form>
        </Section>

        <Section title="Sessions">
          <div className="space-y-3 p-4">
            <p className="text-sm text-muted-foreground">Signed in on a shared or lost device? Sign out everywhere, including here.</p>
            <ConfirmButton variant="outline" disabled={!!impersonator} title="Sign out of every device?" confirmLabel="Sign out everywhere"
              onConfirm={async () => { const ok = await run(() => api.auth.logoutEverywhere(), "Signed out everywhere"); if (ok) router.push("/login"); return ok; }}>
              <LogOut /> Sign out everywhere
            </ConfirmButton>
          </div>
        </Section>

        {approver && (
          <Section title="Delegate approvals">
            <div className="space-y-4 p-4">
              <p className="text-sm text-muted-foreground">Going on leave? Route your leave, expense and attendance approvals to a colleague for those dates.</p>
              {delegation && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-accent/40 px-3 py-2 text-sm">
                  <span>Delegated to <b>{people.name(delegation.toUserId)}</b> · {formatDate(delegation.from)} – {formatDate(delegation.to)} {delegation.to < today() && <Badge>Ended</Badge>}</span>
                  <Button size="sm" variant="ghost" onClick={() => run(() => api.employees.setDelegation(null), "Delegation removed")}>Remove</Button>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Colleague" className="sm:col-span-3">
                  <Select value={delegate.toUserId} onChange={(e) => setDelegate({ ...delegate, toUserId: e.target.value })}>
                    <option value="">Choose…</option>
                    {people.active.filter((p) => p.id !== user.id).map((p) => <option key={p.id} value={p.id}>{p.name} · {ROLE_LABELS[p.role]}</option>)}
                  </Select>
                </Field>
                <Field label="From"><Input type="date" min={today()} value={delegate.from} onChange={(e) => setDelegate({ ...delegate, from: e.target.value })} /></Field>
                <Field label="To"><Input type="date" min={delegate.from} value={delegate.to} onChange={(e) => setDelegate({ ...delegate, to: e.target.value })} /></Field>
                <div className="flex items-end"><Button className="w-full" disabled={!delegate.toUserId} onClick={() => run(() => api.employees.setDelegation(delegate), "Approvals delegated")}>Delegate</Button></div>
              </div>
            </div>
          </Section>
        )}

        <Section title="Appearance">
          <div className="space-y-3 p-4">
            <p className="text-sm text-muted-foreground">Choose a color theme for dark mode.</p>
            <DarkThemePicker />
          </div>
        </Section>
      </div>
    </>
  );
}
