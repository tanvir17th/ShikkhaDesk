import { Suspense } from "react";
import { Concessions } from "./concessions";

export default function Page() {
  return (
    <Suspense>
      <Concessions />
    </Suspense>
  );
}
