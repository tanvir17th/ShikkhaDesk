import { Suspense } from "react";
import { Invoices } from "./invoices";

export default function Page() {
  return (
    <Suspense>
      <Invoices />
    </Suspense>
  );
}
