import { PlatformShell } from "@/components/layout/platform-shell";
import { AppProvider } from "@/providers/app-provider";

export const metadata = { title: "Platform" };

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <PlatformShell>{children}</PlatformShell>
    </AppProvider>
  );
}
