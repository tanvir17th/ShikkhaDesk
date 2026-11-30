import { Suspense } from "react";
import { ApplyForm } from "./apply-form";

export const metadata = { title: "Apply for admission" };

async function WithTenant({ params }: { params: Promise<{ tenant: string }> }) {
  return <ApplyForm tenant={(await params).tenant} />;
}

export default function Page({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <Suspense>
      <WithTenant params={params} />
    </Suspense>
  );
}
