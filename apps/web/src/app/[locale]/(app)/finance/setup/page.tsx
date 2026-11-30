import { Suspense } from "react";
import { FeeSetup } from "./fee-setup";

export default function Page() {
  return (
    <Suspense>
      <FeeSetup />
    </Suspense>
  );
}
