"use client";

import * as React from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLiveQuery } from "@/hooks/use-live-query";
import { formatDate } from "@/core/infrastructure/dates";
import { useServices } from "@/providers/app-provider";

export function NotificationBell() {
  const services = useServices();
  const [open, setOpen] = React.useState(false);
  const { data = [] } = useLiveQuery(() => services.workspace.notifications());
  const unread = data.filter((n) => !n.read).length;
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="icon" aria-label={`Notifications (${unread} unread)`} onClick={() => setOpen((o) => !o)}>
        <Bell />
        {unread > 0 && <span className="absolute top-1 right-1 size-2 rounded-full bg-danger" />}
      </Button>
      {open && (
        <div className="animate-in absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && (
              <button className="text-xs text-primary" onClick={() => services.workspace.markNotificationsRead()}>Mark all read</button>
            )}
          </div>
          <ul className="max-h-96 divide-y overflow-y-auto">
            {data.length === 0 && <li className="p-4 text-center text-sm text-muted-foreground">You are all caught up</li>}
            {data.slice(0, 30).map((n) => (
              <li key={n.id} className={n.read ? "" : "bg-accent/50"}>
                <Link href={n.link ?? "#"} onClick={() => setOpen(false)} className="block px-4 py-2.5 hover:bg-muted">
                  <p className="text-sm font-medium">{n.title}</p>
                  <p className="text-xs text-muted-foreground">{n.body}</p>
                  <p className="mt-0.5 text-[10px] text-muted-foreground">{formatDate(n.createdAt.slice(0, 10))}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
