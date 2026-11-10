import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { AppProvider } from "@/providers/app-provider";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <WorkspaceShell>{children}</WorkspaceShell>
    </AppProvider>
  );
}
