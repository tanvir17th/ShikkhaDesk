import { Suspense } from "react";
import { Notices } from "./notices";

export default function Page() {
  return (
    <Suspense>
      <Notices />
    </Suspense>
  );
}
