import { Suspense } from "react";
import { PaymentView } from "./payment-view";

export default async function Page({ params }: { params: Promise<{ paymentId: string }> }) {
  return (
    <Suspense>
      <PaymentView paymentId={(await params).paymentId} />
    </Suspense>
  );
}
