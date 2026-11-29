import { AppShell } from "@/components/app/app-shell";
import { SessionProvider } from "@/lib/client/session";

export default function AppLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <SessionProvider>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
