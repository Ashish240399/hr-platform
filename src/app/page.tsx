import Link from "next/link";
import { Check } from "lucide-react";
import { BRAND } from "@/config/brand";
import { MODULE_UI } from "@/config/module-ui";
import { CATEGORY_LABELS, DEFAULT_PLANS, MODULES, ModuleCatalog } from "@/core/modules/catalog";

export default function Landing() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <span className="flex items-center gap-2 font-semibold">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">P</span>
          {BRAND.name}
        </span>
        <Link href="/login" className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">Sign in / demo</Link>
      </header>

      <section className="mx-auto max-w-6xl px-4 pt-12 pb-16 text-center sm:px-6 sm:pt-20">
        <p className="mb-3 inline-block rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">Multi-tenant HRMS · sold module by module</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
          Run HR, attendance, leave and payroll for every company you serve.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
          One platform, many companies. Pick a plan per company and switch modules on or off — employees only ever see what their company bought.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/login" className="rounded-lg bg-primary px-5 py-2.5 font-medium text-primary-foreground">Open the live demo</Link>
          <a href="#pricing" className="rounded-lg border bg-card px-5 py-2.5 font-medium">See plans</a>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <h2 className="mb-6 text-center text-2xl font-semibold">{MODULES.length} modules</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((m) => {
            const ui = MODULE_UI[m.id];
            const Icon = ui.icon;
            return (
              <div key={m.id} className="rounded-xl border bg-card p-4">
                <div className="flex items-center gap-2">
                  <span className="rounded-lg p-1.5" style={{ background: `${ui.color}1f`, color: ui.color }}><Icon className="size-4" /></span>
                  <span className="font-medium">{m.name}</span>
                  <span className="ml-auto text-[11px] text-muted-foreground">{CATEGORY_LABELS[m.category]}</span>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">{m.tagline}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <h2 className="mb-6 text-center text-2xl font-semibold">Plans</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {DEFAULT_PLANS.map((p) => (
            <div key={p.id} className={`rounded-2xl border bg-card p-6 ${p.highlighted ? "ring-2 ring-primary" : ""}`}>
              <h3 className="text-lg font-semibold">{p.name}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
              <p className="mt-4 text-3xl font-bold">₹{p.pricePerEmployee}<span className="text-sm font-normal text-muted-foreground"> / employee / month</span></p>
              <p className="text-xs text-muted-foreground">Up to {p.seatLimit.toLocaleString("en-IN")} employees</p>
              <ul className="mt-4 space-y-1.5 text-sm">
                {p.modules.filter((m) => !ModuleCatalog.get(m).core).map((m) => (
                  <li key={m} className="flex items-center gap-2"><Check className="size-4 text-success" />{ModuleCatalog.get(m).name}</li>
                ))}
                <li className="flex items-center gap-2"><Check className="size-4 text-success" />Core HR, org chart, self-service</li>
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-muted-foreground">Plans and their modules are fully configurable by the platform owner.</p>
      </section>
      <footer className="border-t py-6 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} {BRAND.name}. Demo build.</footer>
    </div>
  );
}
