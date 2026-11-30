import { Suspense } from "react";
import { NoticeView } from "../notices";

async function WithId({ params }: { params: Promise<{ noticeId: string }> }) {
  return <NoticeView id={(await params).noticeId} />;
}

export default function Page({ params }: { params: Promise<{ noticeId: string }> }) {
  return (
    <Suspense>
      <WithId params={params} />
    </Suspense>
  );
}
