import { Suspense } from "react";
import { StudentDirectory } from "./student-directory";

export const metadata = { title: "Students" };

export default function StudentsPage() {
  return (
    <Suspense>
      <StudentDirectory />
    </Suspense>
  );
}
