import type { AppTx } from "../database/prisma.factory.js";
import type { AssignmentRole } from "../generated/prisma/client.js";

/**
 * Is the signed-in user (via their employee → teacher profile) assigned to this section
 * (and subject, when given) on `date`? Used for "teachers only touch their own classes".
 */
export async function hasTeachingAssignment(
  tx: AppTx,
  userId: string,
  sectionId: string,
  opts: { subjectId?: string | null; roles: AssignmentRole[]; date: Date },
): Promise<boolean> {
  const n = await tx.teacherAssignment.count({
    where: {
      sectionId,
      role: { in: opts.roles },
      ...(opts.subjectId ? { subjectId: opts.subjectId } : {}),
      effectiveFrom: { lte: opts.date },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: opts.date } }],
      teacher: { isActive: true, employee: { userId, status: "ACTIVE" } },
    },
  });
  return n > 0;
}

/** Sections the user currently teaches (for "my classes" pickers). */
export async function myTeachingSections(tx: AppTx, userId: string, date: Date) {
  return tx.teacherAssignment.findMany({
    where: {
      effectiveFrom: { lte: date },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: date } }],
      teacher: { isActive: true, employee: { userId, status: "ACTIVE" } },
    },
    select: { role: true, sectionId: true, subjectId: true },
  });
}
