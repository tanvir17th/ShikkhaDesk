import { Suspense } from "react";
import { PlatformAudit } from "./platform-audit";

export const metadata = { title: "Audit log" };

export default function Page() {
  return (
    <Suspense>
      <PlatformAudit />
    </Suspense>
  );
}
