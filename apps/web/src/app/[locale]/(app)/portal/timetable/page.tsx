import { Suspense } from "react";
import { PortalTimetable } from "./portal-timetable";

export default function Page() {
  return (
    <Suspense>
      <PortalTimetable />
    </Suspense>
  );
}
