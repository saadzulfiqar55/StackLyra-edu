import { NextRequest } from "next/server";
import { readJson, tenantRoute } from "@/core/http/tenant-route";
import { TimetableService } from "@/modules/timetable/timetable.service";
import { TimetableBody } from "./schema";

export async function GET() {
  return tenantRoute("timetable:view", "read", async ({ tx, actor }) => ({
    timetables: await TimetableService.listTimetables(tx, actor.tenantId),
  }));
}

export async function POST(req: NextRequest) {
  return tenantRoute(
    "timetable:manage",
    "write",
    async ({ tx, actor }) => TimetableService.createTimetable(tx, actor.tenantId, TimetableBody.parse(await readJson(req)), actor),
    201
  );
}
