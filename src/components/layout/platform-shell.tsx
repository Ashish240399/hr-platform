"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Building2, LayoutDashboard, Layers, LogOut, Puzzle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BRAND } from "@/config/brand";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";
import { useApp } from "@/providers/app-provider";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/platform", label: "Overview", icon: LayoutDashboard },
  { href: "/platform/companies", label: "Companies", icon: Building2 },
  { href: "/platform/plans", label: "Plans & pricing", icon: Layers },
  { href: "/platform/modules", label: "Module catalog", icon: Puzzle },
];

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const { user } = useApp();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (!user) router.replace("/login");
    else if (user.role !== "super_admin") router.replace("/app");
  }, [user, router]);
  if (user?.role !== "super_admin") return null;

  const active = (href: string) => (href === "/platform" ? pathname === href : pathname.startsWith(href));
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Link href="/platform" className="flex items-center gap-2 font-semibold">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">P</span>
            <span className="hidden sm:inline">{BRAND.name} Platform</span>
          </Link>
          <nav className="ml-2 hidden gap-1 md:flex" aria-label="Platform">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={cn("rounded-lg px-3 py-1.5 text-sm", active(n.href) ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex-1" />
          <span className="hidden text-sm text-muted-foreground sm:inline">{user.name}</span>
          <ThemeToggle />
          <Button variant="ghost" size="icon" aria-label="Sign out" onClick={async () => { await api.auth.logout().catch(() => undefined); router.push("/login"); }}>
            <LogOut />
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:pb-10">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-card md:hidden" aria-label="Platform quick">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px]", active(n.href) ? "text-primary" : "text-muted-foreground")}>
            <n.icon className="size-5" />
            {n.label.split(" ")[0]}
          </Link>
        ))}
      </nav>
    </div>
  );
}
