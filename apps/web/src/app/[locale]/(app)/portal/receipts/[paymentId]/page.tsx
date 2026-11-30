import { Suspense } from "react";
import { PaymentView } from "../../../finance/payments/[paymentId]/payment-view";

async function WithId({ params }: { params: Promise<{ paymentId: string }> }) {
  return <PaymentView paymentId={(await params).paymentId} portal />;
}

export default function Page({ params }: { params: Promise<{ paymentId: string }> }) {
  return (
    <Suspense>
      <WithId params={params} />
    </Suspense>
  );
}
