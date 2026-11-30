import { Suspense } from "react";
import { PaymentReturn } from "./payment-return";

export const metadata = { title: "Payment" };

export default function PaymentSuccessPage() {
  return (
    <Suspense>
      <PaymentReturn />
    </Suspense>
  );
}
