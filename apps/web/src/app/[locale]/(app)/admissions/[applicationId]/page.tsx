import { Suspense } from "react";
import { ApplicationView } from "./application-view";

async function WithId({ params }: { params: Promise<{ applicationId: string }> }) {
  return <ApplicationView id={(await params).applicationId} />;
}

export default function Page({ params }: { params: Promise<{ applicationId: string }> }) {
  return (
    <Suspense>
      <WithId params={params} />
    </Suspense>
  );
}
