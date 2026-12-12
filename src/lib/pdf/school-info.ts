import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

/**
 * Lightweight, zero-dependency PDF metadata types & helpers.
 * Safe to import statically in client components without pulling in `jspdf`.
 */
export interface PdfSchoolInfo {
  name: string;
  logoUrl?: string;
  address?: string;
  phone?: string;
  email?: string;
}

export interface ChallanPdfItem {
  id: string;
  challanNo: string;
  billingMonth: string;
  issueDate: string;
  dueDate: string;
  status: string;
  grossAmountMinor: number;
  discountMinor: number;
  lateFeeMinor: number;
  lateFeeWaivedMinor: number;
  netPayableMinor: number;
  paidMinor: number;
  balanceMinor: number;
  student: {
    name: string;
    admissionNo: string;
    rollNumber?: string;
    className?: string;
    sectionName?: string;
  };
  guardian?: {
    fullName?: string;
    phone?: string;
    familyCode?: string;
  };
  lines: Array<{
    description: string;
    grossMinor: number;
    discountMinor: number;
    netMinor: number;
  }>;
}

export function schoolInfoFromBootstrap(data: WorkspaceBootstrapData): PdfSchoolInfo {
  const branding = data.branding;
  const useCustom = Boolean(branding?.useCustomBranding);
  return {
    name:
      useCustom && branding?.brandName?.trim()
        ? branding.brandName.trim()
        : data.tenant.name,
    logoUrl:
      useCustom && branding?.brandLogoUrl?.trim()
        ? branding.brandLogoUrl.trim()
        : "",
    address: data.tenant.settings?.address || "",
    phone: data.tenant.settings?.phone || "",
    email: data.tenant.settings?.email || "",
  };
}

/**
 * Lazy-loads the PDF engine on demand and catches offline chunk-load errors
 * cleanly so callers never trigger unhandled promise rejections.
 */
export async function withPdfModule(
  fn: (pdf: typeof import("./index")) => void | Promise<void>,
  onError?: (message: string) => void
): Promise<boolean> {
  try {
    const pdf = await import("./index");
    await fn(pdf);
    return true;
  } catch {
    onError?.("Could not load the PDF generator. Check your internet connection and try again.");
    return false;
  }
}
