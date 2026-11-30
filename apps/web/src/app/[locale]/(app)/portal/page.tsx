import { Suspense } from "react";
import { PortalHome } from "./portal-home";

export default function Page() {
  return (
    <Suspense>
      <PortalHome />
    </Suspense>
  );
}
