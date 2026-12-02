import TenantLoginForm from "@/components/auth/TenantLoginForm";
import { resolveHostTenantBranding } from "@/core/saas/tenant-host";

export default async function LoginPage() {
  const hostInfo = await resolveHostTenantBranding();

  return (
    <TenantLoginForm
      boundSlug={hostInfo?.slug}
      hostBranding={
        hostInfo
          ? { schoolName: hostInfo.schoolName, branding: hostInfo.branding }
          : null
      }
    />
  );
}
