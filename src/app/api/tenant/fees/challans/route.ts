import { NextRequest, NextResponse } from "next/server";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { feeChallanLines, feeChallans } from "@/db/schema/finance";
import { requireTenantSession } from "@/core/auth/session";
import { toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";
import { readJson } from "@/core/http/tenant-route";
import { isValidBillingMonth, isValidIsoDate } from "@/core/time";
import { FeesService } from "@/modules/fees/fees.service";

const GenerateChallanSchema = z.object({
  billingMonth: z.string().refine(isValidBillingMonth, "Use valid YYYY-MM format"),
  dueDate: z.string().refine(isValidIsoDate, "Use valid YYYY-MM-DD calendar date"),
  classId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  includeAnnual: z.boolean().optional(),
});

/** Paginated challan listing for large schools (replaces relying solely on bootstrap's 250-row snapshot). */
export async function GET(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:challan:view");
    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get("page") || 1) || 1);
    const limit = Math.min(200, Math.max(1, Number(sp.get("limit") || 50) || 50));
    const offset = (page - 1) * limit;
    const status = sp.get("status")?.trim().toUpperCase();
    const billingMonth = sp.get("billingMonth")?.trim();
    const search = sp.get("search")?.trim();

    const data = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const filters = [eq(feeChallans.tenantId, actor.tenantId)];
        if (status && ["UNPAID", "PARTIAL", "PAID", "VOID"].includes(status)) {
          filters.push(eq(feeChallans.status, status as "UNPAID" | "PARTIAL" | "PAID" | "VOID"));
        }
        if (billingMonth && isValidBillingMonth(billingMonth)) {
          filters.push(eq(feeChallans.billingMonth, billingMonth));
        }
        if (search) {
          const pattern = `%${search.replace(/[%_]/g, "")}%`;
          filters.push(or(ilike(feeChallans.challanNo, pattern), ilike(feeChallans.billingMonth, pattern))!);
        }
        const where = and(...filters);

        const [tot] = await tx.select({ total: count() }).from(feeChallans).where(where);
        const rows = await tx
          .select()
          .from(feeChallans)
          .where(where)
          .orderBy(desc(feeChallans.createdAt))
          .limit(limit)
          .offset(offset);

        const ids = rows.map((r) => r.id);
        const lines = ids.length
          ? await tx
              .select()
              .from(feeChallanLines)
              .where(and(eq(feeChallanLines.tenantId, actor.tenantId), inArray(feeChallanLines.challanId, ids)))
          : [];
        const linesByChallan = new Map<string, typeof lines>();
        for (const l of lines) {
          const arr = linesByChallan.get(l.challanId) ?? [];
          arr.push(l);
          linesByChallan.set(l.challanId, arr);
        }

        const total = Number(tot?.total ?? 0);
        return {
          challans: rows.map((r) => ({ ...r, lines: linesByChallan.get(r.id) ?? [] })),
          pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        };
      },
      { mode: "read", actorUserId: actor.id }
    );

    return NextResponse.json(data);
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("fees:challan:generate");
    const body = await readJson(req);
    const parsed = GenerateChallanSchema.parse(body);

    const result = await withTenantDb(
      actor.tenantId,
      (tx) => FeesService.generateChallans(tx, actor.tenantId, parsed, actor),
      { mode: "write", actorUserId: actor.id }
    );

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
