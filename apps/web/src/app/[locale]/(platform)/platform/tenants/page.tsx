import { Suspense } from "react";
import { PlatformTenants } from "./platform-tenants";

export const metadata = { title: "Tenants" };

export default function Page() {
  return (
    <Suspense>
      <PlatformTenants />
    </Suspense>
  );
}
