import { Suspense } from "react";
import { AttendanceSummary } from "./attendance-summary";

export const metadata = { title: "Attendance summary" };
export default function Page() {
  return (
    <Suspense>
      <AttendanceSummary />
    </Suspense>
  );
}
