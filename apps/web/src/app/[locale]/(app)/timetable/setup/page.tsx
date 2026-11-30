import { Suspense } from "react";
import { TimetableSetup } from "./timetable-setup";

export const metadata = { title: "Bell schedule & rooms" };

export default function Page() {
  return (
    <Suspense>
      <TimetableSetup />
    </Suspense>
  );
}
