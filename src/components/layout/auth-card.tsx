import Link from "next/link";
import { Card } from "@/components/ui/card";
import { BRAND } from "@/config/brand";

/** Centered card used by the sign-in side pages (forgot / reset password). */
export function AuthCard({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <Link href="/" className="mb-6 flex items-center gap-2 font-semibold">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">P</span>
        {BRAND.name}
      </Link>
      <Card className="p-6">
        <h1 className="text-xl font-semibold">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        <div className="mt-5">{children}</div>
      </Card>
      <Link href="/login" className="mt-4 text-center text-sm text-primary hover:underline">Back to sign in</Link>
    </div>
  );
}
