import { Suspense } from "react";
import { AttendanceTaker } from "./attendance-taker";

export const metadata = { title: "Attendance" };
export default function AttendancePage() {
  return (
    <Suspense>
      <AttendanceTaker />
    </Suspense>
  );
}
