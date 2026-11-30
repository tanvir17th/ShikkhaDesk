import { Suspense } from "react";
import { Collect } from "./collect";

export default function Page() {
  return (
    <Suspense>
      <Collect />
    </Suspense>
  );
}
