import { Suspense } from "react";
import { PortalResults } from "./portal-results";

export default function Page() {
  return (
    <Suspense>
      <PortalResults />
    </Suspense>
  );
}
