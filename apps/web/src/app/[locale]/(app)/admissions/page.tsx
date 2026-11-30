import { Suspense } from "react";
import { Admissions } from "./admissions";

export default function Page() {
  return (
    <Suspense>
      <Admissions />
    </Suspense>
  );
}
