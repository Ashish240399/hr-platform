"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutGrid, LogOut, Monitor, Settings, UserCircle, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/ui/misc";
import { BRAND } from "@/config/brand";
import { MOBILE_MODULES, MOBILE_TAB_PRIORITY, isMobileModule } from "@/config/mobile";
import { MODULE_UI } from "@/config/module-ui";
import type { ModuleId } from "@/core/domain/types";
import { MODULES, ModuleCatalog } from "@/core/modules/catalog";
import { api } from "@/lib/api/client";
import { cn, ROLE_LABELS } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { ChangePasswordGate } from "./change-password-gate";
import { NotificationBell } from "./notification-bell";
import { ThemeToggle } from "./theme-toggle";

/** Short labels that fit under a bottom-bar icon. */
const SHORT_LABEL: Partial<Record<ModuleId, string>> = {
  payroll: "Payslips",
  employees: "People",
  announcements: "News",
  recognition: "Kudos",
};

const label = (id: ModuleId) => SHORT_LABEL[id] ?? ModuleCatalog.get(id).name;

/**
 * Phone layout: app bar, a bottom tab bar and a "More" sheet. Only the
 * modules in MOBILE_MODULES are reachable; everything else is web-only.
 */
export function MobileShell({ children, banner, current }: { children: React.ReactNode; banner?: React.ReactNode; current?: ModuleId }) {
  const { user, company, canAccess } = useApp();
  const pathname = usePathname();
  // The sheet closes itself on navigation: it is tied to the path it was opened on.
  const [moreAt, setMoreAt] = React.useState<string>();
  const more = moreAt === pathname;
  const setMore = (open: boolean) => setMoreAt(open ? pathname : undefined);

  if (!user || !company) return null;

  const available = MOBILE_MODULES.filter((id) => canAccess(id));
  const tabs = (MOBILE_TAB_PRIORITY[user.role] ?? MOBILE_TAB_PRIORITY.employee).filter((id) => canAccess(id)).slice(0, 4);
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname.startsWith(href));
  const inMore = !tabs.some((id) => isActive(MODULE_UI[id].href));
  const title = current && current !== "dashboard" ? ModuleCatalog.get(current).name : pathname === "/app" ? company.name : pathname.startsWith("/app/account") ? "Account" : company.name;

  return (
    <div className="min-h-dvh">
      {banner}
      <header className={cn("sticky z-20 flex h-14 items-center gap-2 border-b bg-card/90 px-3 backdrop-blur", banner ? "top-9" : "top-0")}>
        <Link href="/app" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground" aria-label="Home">
          {company.name[0]}
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{title}</p>
          {company.status === "trial" && <Badge tone="amber">Trial</Badge>}
        </div>
        <NotificationBell />
        <Link href={`/app/employees/${user.id}`} aria-label="My profile" className="rounded-full p-1">
          <Avatar name={user.name} photoFileId={user.photoFileId} className="size-8" />
        </Link>
      </header>

      <main className="w-full px-4 pt-4 pb-[calc(5rem+env(safe-area-inset-bottom))]">{children}</main>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
        aria-label="Primary"
      >
        {tabs.map((id) => {
          const ui = MODULE_UI[id];
          const Icon = ui.icon;
          const active = isActive(ui.href);
          return (
            <Link key={id} href={ui.href} aria-current={active ? "page" : undefined} className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "text-primary" : "text-muted-foreground")}>
              <Icon className="size-5" />
              {label(id)}
            </Link>
          );
        })}
        <button onClick={() => setMore(true)} aria-expanded={more} className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", more || inMore ? "text-primary" : "text-muted-foreground")}>
          <LayoutGrid className="size-5" /> More
        </button>
      </nav>

      {more && <MoreSheet onClose={() => setMore(false)} modules={available.filter((id) => !tabs.includes(id))} isActive={isActive} />}
      <ChangePasswordGate />
    </div>
  );
}

function MoreSheet({ onClose, modules, isActive }: { onClose: () => void; modules: ModuleId[]; isActive: (href: string) => boolean }) {
  const { user, company, plan, canAccess } = useApp();
  const router = useRouter();

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (!user || !company) return null;
  const webOnly = MODULES.filter((m) => canAccess(m.id) && !isMobileModule(m.id)).map((m) => m.name);
  if (user.role === "hr_admin") webOnly.push("Company settings");

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="More">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="animate-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-card pb-[env(safe-area-inset-bottom)] shadow-2xl">
        <div className="sticky top-0 flex items-center gap-3 border-b bg-card px-4 py-3">
          <Avatar name={user.name} photoFileId={user.photoFileId} className="size-10" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]} · {company.name}</p>
          </div>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}><X /></Button>
        </div>

        {modules.length > 0 && (
          <div className="grid grid-cols-3 gap-2 p-4">
            {modules.map((id) => {
              const ui = MODULE_UI[id];
              const Icon = ui.icon;
              return (
                <Link key={id} href={ui.href} onClick={onClose} className={cn("flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center text-xs font-medium", isActive(ui.href) && "border-primary bg-accent text-accent-foreground")}>
                  <span className="flex size-9 items-center justify-center rounded-lg" style={{ background: `${ui.color}1f` }}>
                    <Icon className="size-5" style={{ color: ui.color }} />
                  </span>
                  {label(id)}
                </Link>
              );
            })}
          </div>
        )}

        <ul className="divide-y border-y">
          <li><Link href={`/app/employees/${user.id}`} onClick={onClose} className="flex items-center gap-3 px-4 py-3 text-sm"><UserCircle className="size-5 text-muted-foreground" /> My profile</Link></li>
          <li><Link href="/app/account" onClick={onClose} className="flex items-center gap-3 px-4 py-3 text-sm"><Settings className="size-5 text-muted-foreground" /> Account & password</Link></li>
          <li className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span className="pl-8">Appearance</span><ThemeToggle /></li>
          <li>
            <button
              className="flex w-full items-center gap-3 px-4 py-3 text-sm text-danger"
              onClick={async () => {
                await api.auth.logout().catch(() => undefined);
                router.push("/login");
              }}
            >
              <LogOut className="size-5" /> Sign out
            </button>
          </li>
        </ul>

        {webOnly.length > 0 && (
          <div className="flex gap-3 p-4 text-xs text-muted-foreground">
            <Monitor className="size-4 shrink-0" />
            <p><span className="font-medium text-foreground">On the web app:</span> {webOnly.join(", ")}.</p>
          </div>
        )}
        <p className="px-4 pb-4 text-center text-[11px] text-muted-foreground">{plan?.name} plan · {BRAND.name}</p>
      </div>
    </div>
  );
}

/** Shown on phones when a web-only page is opened (e.g. from a link or notification). */
export function DesktopOnlyNotice({ name }: { name: string }) {
  return (
    <Card className="flex flex-col items-center gap-2 p-8 text-center">
      <Monitor className="size-8 text-muted-foreground" />
      <p className="font-medium">{name} is available on the web app</p>
      <p className="max-w-xs text-sm text-muted-foreground">Open {BRAND.name} on a computer or a larger screen to use it.</p>
      <Link href="/app" className="mt-1 text-sm text-primary underline">Back to home</Link>
    </Card>
  );
}
