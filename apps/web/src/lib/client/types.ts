/** Response shapes of the tenant API, as consumed by the web app. */
export interface Campus { id: string; code: string; name: string; address?: string | null; isActive?: boolean; institutionId?: string }
export interface Term { id: string; name: string; nameBn: string | null; sequence: number; startDate: string; endDate: string }
export interface AcademicYear { id: string; institutionId: string; name: string; startDate: string; endDate: string; isCurrent: boolean; terms: Term[]; _count: { enrollments: number } }
export interface Section { id: string; name: string; nameBn: string | null; capacity: number | null; isActive: boolean; campusId: string; campus: { id: string; code: string; name: string } }
export interface Subject { id: string; code: string; name: string; nameBn: string | null; type: string; isActive: boolean; _count?: { classes: number } }
export interface SchoolClass {
  id: string; code: string; name: string; nameBn: string | null; level: string; stream: string; sortOrder: number; isActive: boolean;
  sections: Section[];
  subjects: { id: string; isOptional: boolean; sortOrder: number; subject: Pick<Subject, "id" | "code" | "name" | "nameBn" | "type"> }[];
}
export interface GradeBand { id: string; letter: string; minPercent: number; maxPercent: number; gradePoint: number; isPass: boolean }
export interface GradingVersion { id: string; version: number; status: "DRAFT" | "PUBLISHED" | "RETIRED"; effectiveFrom: string; notes: string | null; publishedAt: string | null; bands: GradeBand[] }
export interface GradingScale { id: string; code: string; name: string; maxGradePoint: number; versions: GradingVersion[] }

export interface StudentListItem {
  id: string; studentNo: string; fullName: string; fullNameBn: string | null; gender: string; status: string;
  enrollment: { rollNo: number | null; status: string; academicYear: { name: string }; class: { code: string; name: string; nameBn: string | null }; section: { name: string; nameBn: string | null; campus: { code: string; name: string } } } | null;
  primaryGuardian: { fullName: string; phone: string; relationship: string } | null;
}
export interface Paginated<T> { items: T[]; total: number; page: number; pageSize: number }

export interface GuardianRef { id: string; fullName: string; fullNameBn?: string | null; phone: string; email?: string | null; occupation?: string | null; nid?: string | null; students?: { student: { id: string; fullName: string; studentNo: string; status?: string } }[] }
export interface StudentProfile {
  id: string; studentNo: string; fullName: string; fullNameBn: string | null; dateOfBirth: string; gender: string; bloodGroup: string | null; religion: string | null;
  nationality: string; birthRegNo?: string | null; phone: string | null; email: string | null; presentAddress: string | null; permanentAddress: string | null;
  status: string; admissionDate: string; institution: { id: string; name: string; nameBn: string | null }; canManage: boolean;
  emergencyContacts: { id: string; name: string; relationship: string; phone: string }[];
  guardians: { id: string; relationship: string; isPrimary: boolean; livesWithStudent: boolean; guardian: GuardianRef }[];
  enrollments: { id: string; status: string; rollNo: number | null; enrolledOn: string; endedOn: string | null; academicYear: { id: string; name: string }; class: { id: string; code: string; name: string; nameBn: string | null }; section: { id: string; name: string; campus: { id: string; name: string } } }[];
  statusHistory: { id: string; fromStatus: string | null; toStatus: string; reason: string; effectiveDate: string; changedAt: string }[];
}

export interface Employee {
  id: string; employeeNo: string; fullName: string; fullNameBn: string | null; designation: string; phone: string; email: string | null; joinDate: string; status: string; employmentType: string;
  campus: { id: string; code: string; name: string }; department: { id: string; name: string } | null;
  teacher: { id: string; specialization: string | null; qualification?: string | null; _count?: { assignments: number }; assignments?: Assignment[] } | null;
}
export interface Assignment {
  id: string; role: "SUBJECT_TEACHER" | "CLASS_TEACHER"; effectiveFrom: string; effectiveTo: string | null;
  academicYear: { id: string; name: string }; section: { id: string; name: string; class: { id: string; code: string; name: string } }; subject: { id: string; code: string; name: string } | null;
}
export interface Department { id: string; code: string; name: string; nameBn: string | null; isActive: boolean; institutionId: string; _count: { employees: number } }
export interface InstitutionDetail {
  id: string; code: string; name: string; nameBn: string | null; type: string; eiin: string | null; phone: string | null; email: string | null; website: string | null;
  addressLine: string | null; district: string | null; timezone: string; logoFileId: string | null; campuses: Campus[]; departments: Department[]; _count: { students: number; classes: number };
}

export interface ExamListItem {
  id: string; code: string; name: string; nameBn: string | null; startDate: string; endDate: string;
  academicYear: { id: string; name: string }; term: { id: string; name: string; nameBn: string | null } | null;
  gradingVersion: { version: number; gradingScale: { code: string; name: string } };
  classes: { id: string; resultStatus: string; class: { id: string; code: string; name: string; nameBn: string | null }; _count: { results: number } }[];
}
export interface ExamComponent { id: string; code: string; name: string; maxMarks: number; passMarks: number | null; weight: number; entered?: number }
export interface ExamClassDetail {
  enterable: { sectionId: string; subjectId: string }[];
  id: string; resultStatus: "DRAFT" | "REVIEWED" | "APPROVED" | "PUBLISHED"; publishedAt: string | null; resultsComputedAt: string | null; marksChangedAt: string | null;
  exam: { id: string; code: string; name: string; nameBn: string | null; startDate: string; endDate: string; academicYear: { name: string } };
  grading: { scale: string; version: number; bands: { letter: string; minPercent: number; gradePoint: number; isPass: boolean }[] };
  class: { id: string; code: string; name: string; nameBn: string | null };
  sections: { id: string; name: string; nameBn: string | null; campus: { name: string } }[];
  students: number;
  subjects: { id: string; subjectId: string; code: string; name: string; nameBn: string | null; isOptional: boolean; components: ExamComponent[]; entered: number; expected: number }[];
  can: { manage: boolean; compute: boolean; approve: boolean; publish: boolean };
}
export interface MarksSheet {
  status: string; canEdit: boolean;
  subject: { id: string; code: string; name: string; nameBn: string | null; isOptional: boolean };
  components: ExamComponent[];
  students: { id: string; studentNo: string; fullName: string; fullNameBn: string | null; rollNo: number | null; marks: Record<string, { value: number | null; isAbsent: boolean } | null> }[];
}
export interface ResultRow {
  id: string; studentId: string; gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number;
  student: { id: string; studentNo: string; fullName: string; fullNameBn: string | null }; enrollment: { rollNo: number | null; section: { name: string } };
  subjects: { code: string; missing: number }[];
}
