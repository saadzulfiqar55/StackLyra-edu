import type { TenantRole } from "@/db/schema/tenant";

export interface PublicUserRow {
  id: string;
  tenantId: string;
  campusId: string | null;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  role: TenantRole;
  isActive: boolean;
  lastLoginAt: Date | string | null;
  createdAt: Date | string;
}

/**
 * Strips `passwordHash` and private credential fields from every client payload.
 */
export function sanitizeUserRow(row: {
  id: string;
  tenantId: string;
  campusId: string | null;
  username: string;
  email: string;
  fullName: string;
  phone: string;
  role: TenantRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  passwordHash?: string;
}): PublicUserRow {
  return {
    id: row.id,
    tenantId: row.tenantId,
    campusId: row.campusId,
    username: row.username,
    email: row.email,
    fullName: row.fullName,
    phone: row.phone,
    role: row.role,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}
