import { ExamClassView } from "./exam-class-view";

export default async function ExamClassPage({ params }: { params: Promise<{ examClassId: string }> }) {
  return <ExamClassView examClassId={(await params).examClassId} />;
}
