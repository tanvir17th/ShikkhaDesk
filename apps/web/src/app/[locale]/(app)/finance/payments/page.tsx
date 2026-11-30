import { Suspense } from "react";
import { Payments } from "./payments";

export default function Page() {
  return (
    <Suspense>
      <Payments />
    </Suspense>
  );
}
