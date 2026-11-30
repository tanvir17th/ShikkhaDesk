import { Suspense } from "react";
import { PortalAttendance } from "./portal-attendance";

export default function Page() {
  return (
    <Suspense>
      <PortalAttendance />
    </Suspense>
  );
}
