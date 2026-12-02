import EduWorkspaceShell from "@/components/shell/EduWorkspaceShell";
import { resolveHostTenantBranding } from "@/core/saas/tenant-host";

export default async function WorkspacePage() {
  const hostInfo = await resolveHostTenantBranding();

  return (
    <EduWorkspaceShell
      hostTenantSlug={hostInfo?.slug}
      hostBranding={
        hostInfo
          ? { schoolName: hostInfo.schoolName, branding: hostInfo.branding }
          : null
      }
    />
  );
}
