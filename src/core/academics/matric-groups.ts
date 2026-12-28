import { and, eq } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import { studyGroups } from "@/db/schema/sis";

/**
 * Standard Pakistan Matric (BISE) study groups for 9th & 10th classes.
 */
export const MATRIC_DEFAULT_STUDY_GROUPS = [
  "Biology Science",
  "Computer Science",
  "Arts",
] as const;

/**
 * Detects Pakistan Matriculation classes (Pre-9th, 9th/IX, 10th/X, SSC, Matric)
 * while avoiding false matches on classes 1-8, 11-12, or unrelated labels.
 */
export function isMatricClassName(name: string): boolean {
  const n = name.trim();
  if (!n) return false;
  return (
    /^(?:pre[-\s]*)?(?:(?:class|grade|std|standard)\s*)?(?:9|10|9th|10th|ix|x)(?:$|[^a-z0-9])/i.test(n) ||
    /(?:^|[^a-z0-9])(?:9th|10th|matric|matriculation|ssc)(?:$|[^a-z0-9])/i.test(n) ||
    /(?:^|[^a-z0-9])(?:class|grade|std|standard)\s*(?:9|10|ix|x)(?:$|[^a-z0-9])/i.test(n)
  );
}

/**
 * Ensures a Pakistan Matric class (9th / 10th) has the default Matric study groups
 * (`Biology Science`, `Computer Science`, `Arts`) if no study groups exist for it yet.
 * Never overwrites or modifies a class that already has custom study groups.
 */
export async function ensureDefaultMatricStudyGroups(
  tx: DbTransaction,
  tenantId: string,
  classId: string,
  className: string
): Promise<boolean> {
  if (!isMatricClassName(className)) return false;

  const existing = await tx
    .select({ id: studyGroups.id })
    .from(studyGroups)
    .where(and(eq(studyGroups.tenantId, tenantId), eq(studyGroups.classId, classId)))
    .limit(1);

  if (existing.length > 0) return false;

  await tx
    .insert(studyGroups)
    .values(
      MATRIC_DEFAULT_STUDY_GROUPS.map((name) => ({
        tenantId,
        classId,
        name,
      }))
    )
    .onConflictDoNothing();

  return true;
}
