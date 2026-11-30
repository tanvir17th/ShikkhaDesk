import { Suspense } from "react";
import { Transcript } from "./transcript";

export const metadata = { title: "Mark sheet" };
export default async function TranscriptPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  return (
    <Suspense>
      <Transcript studentId={studentId} />
    </Suspense>
  );
}
