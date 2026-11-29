import { StudentProfileView } from "./student-profile";

export default async function StudentPage({ params }: { params: Promise<{ studentId: string }> }) {
  const { studentId } = await params;
  return <StudentProfileView studentId={studentId} />;
}
