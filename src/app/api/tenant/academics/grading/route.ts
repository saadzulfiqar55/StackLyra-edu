import { NextRequest } from "next/server";
import { z } from "zod";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { AcademicsService } from "@/modules/academics/academics.service";

const Body = z.object({
  bands: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(10),
        minPercent: z.number().min(0).max(100),
        remark: z.string().trim().max(40).default(""),
        isFail: z.boolean().default(false),
      })
    )
    .min(2)
    .max(15),
});

export async function PUT(req: NextRequest) {
  return tenantRoute("exams:manage", "write", async ({ tx, actor }) => {
    const body = Body.parse(await readJson(req));
    return { gradeBands: await AcademicsService.setGradeBands(tx, actor.tenantId, body.bands, actor) };
  });
}
