"use client";

import { createContext, use, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { MembershipSummary, Permission } from "@shikkhadesk/shared";
import { api } from "./api";

export interface Me {
  user: { id: string; fullName: string; email: string | null; phone: string | null };
  activeTenantId: string | null;
  activeTenant: MembershipSummary | null;
  memberships: MembershipSummary[];
  platformRoles: string[];
  mustChangePassword: boolean;
  /** `only`: student data is reachable solely through teaching assignments (teacher workspace). */
  teaching: { only: boolean; assignments: { sectionId: string; subjectId: string | null; role: "CLASS_TEACHER" | "SUBJECT_TEACHER" }[] };
  permissions: Permission[];
  grants: { roleKey: string; scopeType: string; institutionId: string | null; campusId: string | null }[];
}

const Ctx = createContext<{ me: Me | undefined; isLoading: boolean } | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("auth/me"), staleTime: 60_000 });
  return <Ctx value={{ me: q.data, isLoading: q.isLoading }}>{children}</Ctx>;
}

export function useSession() {
  const ctx = use(Ctx);
  if (!ctx) throw new Error("useSession outside <SessionProvider>");
  return ctx;
}

/** Presentation hint only — the API enforces every permission (FR-005). */
export function useCan() {
  const { me } = useSession();
  const set = new Set(me?.permissions ?? []);
  return (p: Permission) => set.has(p);
}

/** The single institution most screens operate on (tenants with several get a picker later). */
export function useInstitutionId() {
  const { data, error } = useQuery({
    queryKey: ["institutions"],
    queryFn: () => api<{ id: string; name: string; nameBn: string | null; code: string; campuses: { id: string; code: string; name: string }[] }[]>("tenant/institutions"),
    staleTime: 5 * 60_000,
  });
  return { institution: data?.[0], institutions: data ?? [], error };
}
