import { Suspense } from "react";
import { PlatformSubscriptions } from "./platform-subscriptions";

export const metadata = { title: "Subscriptions & invoices" };

export default function Page() {
  return (
    <Suspense>
      <PlatformSubscriptions />
    </Suspense>
  );
}
