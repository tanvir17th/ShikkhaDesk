import { Suspense } from "react";
import { Activate } from "./activate";

export const metadata = { title: "Activate student portal" };

export default function Page() {
  return (
    <Suspense>
      <Activate />
    </Suspense>
  );
}
