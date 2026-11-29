"use client";

import { useQuery } from "@tanstack/react-query";
import { api, qs } from "./api";
import { useInstitutionId } from "./session";
import type { AcademicYear, Department, GradingScale, SchoolClass, Subject } from "./types";

export function useYears() {
  const { institution } = useInstitutionId();
  return useQuery({ queryKey: ["years", institution?.id], enabled: !!institution, queryFn: () => api<AcademicYear[]>(`tenant/academic-years${qs({ institutionId: institution!.id })}`) });
}
export function useClasses() {
  const { institution } = useInstitutionId();
  return useQuery({ queryKey: ["classes", institution?.id], enabled: !!institution, queryFn: () => api<SchoolClass[]>(`tenant/classes${qs({ institutionId: institution!.id })}`) });
}
export function useSubjects() {
  const { institution } = useInstitutionId();
  return useQuery({ queryKey: ["subjects", institution?.id], enabled: !!institution, queryFn: () => api<Subject[]>(`tenant/subjects${qs({ institutionId: institution!.id })}`) });
}
export function useGrading() {
  const { institution } = useInstitutionId();
  return useQuery({ queryKey: ["grading", institution?.id], enabled: !!institution, queryFn: () => api<GradingScale[]>(`tenant/grading-scales${qs({ institutionId: institution!.id })}`) });
}
export function useDepartments() {
  const { institution } = useInstitutionId();
  return useQuery({ queryKey: ["departments", institution?.id], enabled: !!institution, queryFn: () => api<Department[]>(`tenant/departments${qs({ institutionId: institution!.id })}`) });
}

/** Localised label helper: Bangla name when available in the BN UI. */
export const localName = (lang: string, row: { name: string; nameBn?: string | null }) => (lang === "bn" && row.nameBn ? row.nameBn : row.name);
