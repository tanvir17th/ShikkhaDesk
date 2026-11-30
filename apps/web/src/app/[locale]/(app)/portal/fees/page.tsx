import { Suspense } from "react";
import { PortalFees } from "./portal-fees";

export default function Page() {
  return (
    <Suspense>
      <PortalFees />
    </Suspense>
  );
}
