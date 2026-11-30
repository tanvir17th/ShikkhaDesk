import { Suspense } from "react";
import { VerifyReceipt } from "./verify-receipt";

export const metadata = { title: "Verify a receipt" };
export default function Page() {
  return (
    <Suspense>
      <VerifyReceipt />
    </Suspense>
  );
}
