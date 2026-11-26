import { headers } from "next/headers";
import EduWorkspaceShell from "@/components/shell/EduWorkspaceShell";
import { parseHostHeader } from "@/core/saas/tenant-host";

export default async function WorkspacePage() {
  const hdrs = await headers();
  const parsed = parseHostHeader(
    hdrs.get("x-forwarded-host") || hdrs.get("host")
  );

  return <EduWorkspaceShell hostTenantSlug={parsed.slug || undefined} />;
}
