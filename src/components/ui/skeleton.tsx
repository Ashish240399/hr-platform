import * as React from "react";
import { cn } from "@/lib/utils";

/** Placeholder block shown while content loads (shadcn-style). */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("animate-pulse rounded-md bg-foreground/10", className)} {...props} />;
}
