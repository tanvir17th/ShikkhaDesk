import { Suspense } from "react";
import { VerifyReceipt } from "../verify-receipt";

export const metadata = { title: "Verify a receipt" };

async function WithCode({ params }: { params: Promise<{ code: string }> }) {
  return <VerifyReceipt code={(await params).code} />;
}

export default function Page({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense>
      <WithCode params={params} />
    </Suspense>
  );
}
