import { Suspense } from "react";
import { PortalAccount } from "./portal-account";

export default function Page() {
  return (
    <Suspense>
      <PortalAccount />
    </Suspense>
  );
}
