/** Deterministic mock data for the design-system preview (no Math.random → no hydration drift). */

export type StudentStatus = "active" | "applicant" | "transferred" | "graduated" | "withdrawn";

export interface MockStudent {
  id: string;
  studentId: string;
  name: { en: string; bn: string };
  className: string;
  section: string;
  roll: number;
  guardianPhone: string;
  status: StudentStatus;
  attendancePct: number; // 0..1
  /** Outstanding dues in paisa (integer minor units). */
  duesMinor: number;
}

const FIRST = [
  ["Arif", "আরিফ"], ["Nusrat", "নুসরাত"], ["Tanvir", "তানভীর"], ["Sadia", "সাদিয়া"], ["Rakib", "রাকিব"],
  ["Farzana", "ফারজানা"], ["Imran", "ইমরান"], ["Mehjabin", "মেহজাবিন"], ["Sabbir", "সাব্বির"], ["Tahmina", "তাহমিনা"],
  ["Rafi", "রাফি"], ["Anika", "আনিকা"], ["Shuvo", "শুভ"], ["Lamia", "লামিয়া"], ["Fahim", "ফাহিম"],
] as const;
const LAST = [
  ["Hossain", "হোসেন"], ["Rahman", "রহমান"], ["Ahmed", "আহমেদ"], ["Chowdhury", "চৌধুরী"], ["Islam", "ইসলাম"],
  ["Karim", "করিম"], ["Sarkar", "সরকার"], ["Das", "দাস"],
] as const;
const CLASSES = ["Class 6", "Class 7", "Class 8", "Class 9", "Class 10"];
const SECTIONS = ["A", "B", "C"];
const STATUSES: StudentStatus[] = ["active", "active", "active", "active", "active", "active", "applicant", "transferred", "withdrawn", "graduated"];

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export const MOCK_STUDENTS: MockStudent[] = (() => {
  const rnd = seeded(42);
  return Array.from({ length: 137 }, (_, i) => {
    const f = FIRST[Math.floor(rnd() * FIRST.length)]!;
    const l = LAST[Math.floor(rnd() * LAST.length)]!;
    const dues = rnd() < 0.55 ? 0 : Math.round(rnd() * 25) * 50000; // multiples of ৳500
    return {
      id: `stu_${i + 1}`,
      studentId: `UHS-26-${String(1001 + i).padStart(5, "0")}`,
      name: { en: `${f[0]} ${l[0]}`, bn: `${f[1]} ${l[1]}` },
      className: CLASSES[Math.floor(rnd() * CLASSES.length)]!,
      section: SECTIONS[Math.floor(rnd() * SECTIONS.length)]!,
      roll: (i % 45) + 1,
      guardianPhone: `01${7 + Math.floor(rnd() * 3)}${String(Math.floor(rnd() * 1e8)).padStart(8, "0")}`,
      status: STATUSES[Math.floor(rnd() * STATUSES.length)]!,
      attendancePct: 0.62 + rnd() * 0.38,
      duesMinor: dues,
    };
  });
})();

export const CLASS_OPTIONS = CLASSES;
export const STATUS_OPTIONS: StudentStatus[] = ["active", "applicant", "transferred", "graduated", "withdrawn"];

/** A guardian already on file — used to demo duplicate detection in the admission form. */
export const EXISTING_GUARDIAN = {
  phone: "01712345678",
  name: "Abdul Karim",
  children: ["Rafi Karim (Class 8-B)"],
};

/** Bangladesh SSC/HSC-style 5-point scale — versioned, configurable per tenant (BR-005). */
export const GRADING_SCALE = {
  id: "bd-gpa5",
  version: "2026.1",
  bands: [
    { min: 80, grade: "A+", gp: 5.0 },
    { min: 70, grade: "A", gp: 4.0 },
    { min: 60, grade: "A-", gp: 3.5 },
    { min: 50, grade: "B", gp: 3.0 },
    { min: 40, grade: "C", gp: 2.0 },
    { min: 33, grade: "D", gp: 1.0 },
    { min: 0, grade: "F", gp: 0.0 },
  ],
} as const;

export function gradeFor(pct: number) {
  return GRADING_SCALE.bands.find((b) => pct >= b.min)!;
}
