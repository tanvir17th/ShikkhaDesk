import { AppShell } from "@/components/app/app-shell";
import { SessionProvider } from "@/lib/client/session";
import { PlatformGuard } from "./platform-guard";

/** SaaS console (SRS 5.2) — same shell, platform navigation. The API enforces every permission. */
export default function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SessionProvider>
      <AppShell area="platform">
        <PlatformGuard>{children}</PlatformGuard>
      </AppShell>
    </SessionProvider>
  );
}
