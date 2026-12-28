import { NextRequest } from "next/server";
import { z } from "zod";
import { hasTenantPermission } from "@/core/auth/permissions";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { SisService } from "@/modules/sis/sis.service";

const BulkStudentsSchema = z.object({
  autoCreateMissingClasses: z.boolean().default(true),
  rows: z
    .array(
      z.object({
        firstName: z.string().trim().min(1).max(160),
        lastName: z.string().trim().max(80).optional().default(""),
        className: z.string().trim().min(1).max(60),
        sectionName: z.string().trim().max(30).default("A"),
        rollNumber: z.string().max(20).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
        bFormNo: z.string().max(40).optional(),
        guardianName: z.string().trim().min(1).max(100),
        guardianPhone: z.string().trim().min(3).max(30),
        guardianAddress: z.string().max(240).optional(),
      })
    )
    .min(1)
    .max(500),
});

export async function POST(req: NextRequest) {
  return tenantRoute(
    "sis:students:write",
    "write",
    async ({ tx, actor }) => {
      const parsed = BulkStudentsSchema.parse(await readJson(req));
      // Only roles with sis:academics:manage may auto-create missing classes/sections during import.
      const allowCreateClasses =
        parsed.autoCreateMissingClasses &&
        hasTenantPermission(actor.role, "sis:academics:manage");
      return SisService.bulkImportStudents(
        tx,
        actor.tenantId,
        parsed.rows,
        allowCreateClasses,
        actor
      );
    },
    201
  );
}
