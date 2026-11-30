import { Suspense } from "react";
import { ExamsList } from "./exams-list";

export const metadata = { title: "Exams" };
export default function ExamsPage() {
  return (
    <Suspense>
      <ExamsList />
    </Suspense>
  );
}
