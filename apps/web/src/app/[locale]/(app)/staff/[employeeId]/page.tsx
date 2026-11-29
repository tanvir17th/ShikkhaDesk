import { StaffProfile } from "./staff-profile";

export default async function StaffMemberPage({ params }: { params: Promise<{ employeeId: string }> }) {
  return <StaffProfile employeeId={(await params).employeeId} />;
}
