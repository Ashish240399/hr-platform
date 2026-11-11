"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Settings, ShieldAlert, UserCircle } from "lucide-react";
import { Avatar } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/shared";
import { BRAND } from "@/config/brand";
import { MODULE_UI } from "@/config/module-ui";
import { DESKTOP_ONLY_PATHS, isMobileModule } from "@/config/mobile";
import type { ModuleId } from "@/core/domain/types";
import { CATEGORY_LABELS, MODULES, ModuleCatalog, type ModuleCategory } from "@/core/modules/catalog";
import { api } from "@/lib/api/client";
import { useIsMobile } from "@/hooks/use-is-mobile";
import { cn, ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";
import { ChangePasswordGate } from "./change-password-gate";
import { DesktopOnlyNotice, MobileShell } from "./mobile-shell";

export function moduleForPath(path: string): ModuleId | undefined {
  const seg = path.split("/")[2];
  if (!seg) return "dashboard";
  return MODULES.find((m) => MODULE_UI[m.id].href === `/app/${seg}`)?.id;
}

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const { user, company, plan, impersonator, canAccess, modules } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();

  React.useEffect(() => {
    if (!user) router.replace("/login");
    else if (user.role === "super_admin") router.replace("/platform");
  }, [user, router]);

  if (!user || !company) return null;

  const visible = MODULES.filter((m) => canAccess(m.id));
  const groups = (Object.keys(CATEGORY_LABELS) as ModuleCategory[])
    .map((cat) => ({ cat, items: visible.filter((m) => m.category === cat) }))
    .filter((g) => g.items.length);
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname.startsWith(href));

  const current = moduleForPath(pathname);
  const allowed = !current || canAccess(current);
  const blockedReason = (() => {
    if (!current || allowed) return "";
    if (company.status === "suspended") return "This workspace is suspended.";
    const def = ModuleCatalog.get(current);
    if (!modules.includes(current))
      return `${def.name} is not included in your ${plan?.name ?? ""} plan. Contact your provider to upgrade.`;
    return `Your role does not have access to ${def.name}.`;
  })();

  const banner = impersonator && <ImpersonationBanner companyName={company.name} companyId={company.id} userName={user.name} />;
  const content = allowed ? children : <ErrorState message={blockedReason} />;

  if (isMobile) {
    const desktopOnly = allowed && ((current && !isMobileModule(current)) || DESKTOP_ONLY_PATHS.some((p) => pathname.startsWith(p)));
    return (
      <MobileShell banner={banner} current={current}>
        {desktopOnly ? <DesktopOnlyNotice name={current && current !== "dashboard" ? ModuleCatalog.get(current).name : "Company settings"} /> : content}
      </MobileShell>
    );
  }

  const nav = (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4" aria-label="Main">
      {groups.map((g) => (
        <div key={g.cat}>
          <p className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{CATEGORY_LABELS[g.cat]}</p>
          <ul className="space-y-0.5">
            {g.items.map((m) => {
              const ui = MODULE_UI[m.id];
              const Icon = ui.icon;
              return (
                <li key={m.id}>
                  <Link
                    href={ui.href}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm transition",
                      isActive(ui.href) ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-4" style={{ color: ui.color }} />
                    {m.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {user.role === "hr_admin" && (
        <div>
          <p className="mb-1 px-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">Admin</p>
          <Link href="/app/settings" className={cn("flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm", isActive("/app/settings") ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>
            <Settings className="size-4" /> Company settings
          </Link>
        </div>
      )}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-2.5 border-b px-4 py-3.5">
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">{company.name[0]}</span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{company.name}</p>
        <p className="text-xs text-muted-foreground">{plan?.name} plan · {BRAND.name}</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r bg-card">
        {brand}
        {nav}
      </aside>

      {banner}

      <header className={cn("sticky z-20 flex h-14 items-center gap-2 border-b bg-card/90 px-5 backdrop-blur", impersonator ? "top-9" : "top-0")}>
        <div className="min-w-0 flex-1">
          {company.status === "trial" && <Badge tone="amber">Trial{company.trialEndsAt ? ` until ${company.trialEndsAt}` : ""}</Badge>}
        </div>
        <ThemeToggle />
        <NotificationBell />
        <UserMenu />
      </header>

      <main className="mx-auto w-full max-w-7xl px-6 pt-5 pb-10">{content}</main>
      <ChangePasswordGate />
    </div>
  );
}

function ImpersonationBanner({ companyName, companyId, userName }: { companyName: string; companyId: string; userName: string }) {
  const router = useRouter();
  return (
    <div className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-2 bg-amber-500 px-4 py-1.5 text-sm text-black">
      <ShieldAlert className="size-4" />
      Support access: you are viewing {companyName} as {userName}.
      <button
        className="font-semibold underline"
        onClick={async () => {
          await api.auth.stopImpersonating().catch(() => undefined);
          router.push(`/platform/companies/${companyId}`);
        }}
      >
        Return to platform
      </button>
    </div>
  );
}

export function UserMenu() {
  const { user } = useApp();
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (!user) return null;
  return (
    <div className="relative" ref={ref}>
      <button className="flex items-center gap-2 rounded-lg p-1 hover:bg-muted" onClick={() => setOpen((o) => !o)} aria-label="Account menu">
        <Avatar name={user.name} photoFileId={user.photoFileId} className="size-8" />
        <span className="hidden text-left sm:block">
          <span className="block text-sm leading-tight font-medium">{user.name}</span>
          <span className="block text-xs leading-tight text-muted-foreground">{ROLE_LABELS[user.role]}</span>
        </span>
      </button>
      {open && (
        <div className="animate-in absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-xl border bg-card py-1 shadow-xl">
          <Link href={`/app/employees/${user.id}`} onClick={() => setOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted"><UserCircle className="size-4" /> My profile</Link>
          <Link href="/app/account" onClick={() => setOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted"><Settings className="size-4" /> Account & password</Link>
          <button
            className="flex w-full items-center gap-2 px-3 py-2 text-sm text-danger hover:bg-muted"
            onClick={async () => {
              await api.auth.logout().catch(() => undefined);
              router.push("/login");
            }}
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
