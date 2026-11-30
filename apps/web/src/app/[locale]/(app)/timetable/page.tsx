import { Suspense } from "react";
import { Timetable } from "./timetable";

export default function Page() {
  return (
    <Suspense>
      <Timetable />
    </Suspense>
  );
}
