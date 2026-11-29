import { Suspense } from "react";
import { StaffDirectory } from "./staff-directory";

export const metadata = { title: "Staff" };
export default function StaffPage() {
  return (
    <Suspense>
      <StaffDirectory />
    </Suspense>
  );
}
