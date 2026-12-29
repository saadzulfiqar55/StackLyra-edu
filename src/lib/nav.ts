import type { TenantRole } from "@/db/schema/tenant";
import type { NavEntry } from "./workspace-types";

export const EDU_BRAND_CONFIG = {
  productName: "StackLyra Edu",
  workspaceSubtitle: "School & Campus Workspace",
};

export interface EduNavItemConfig extends NavEntry {
  section: "PRIMARY" | "SYSTEM";
  excludeRoles?: TenantRole[];
}

export const EDU_NAV_ITEMS: EduNavItemConfig[] = [
  { key: "dashboard", label: "Dashboard", section: "PRIMARY", excludeRoles: ["HR"] },
  {
    key: "students",
    label: "Students & SIS",
    permission: "sis:students:view",
    section: "PRIMARY",
  },
  {
    key: "admissions",
    label: "Admissions",
    permission: "admissions:manage",
    section: "PRIMARY",
  },
  {
    key: "fees",
    label: "Fee Counter & Challans",
    permission: "fees:challan:view",
    section: "PRIMARY",
  },
  {
    key: "attendance",
    label: "Attendance",
    permission: "attendance:view",
    section: "PRIMARY",
  },
  {
    key: "exams",
    label: "Exams & Results",
    permission: "exams:results:view",
    section: "PRIMARY",
  },
  {
    key: "timetable",
    label: "Timetable",
    permission: "timetable:view",
    section: "PRIMARY",
  },
  {
    key: "calendar",
    label: "Academic Calendar",
    permission: "sis:students:view",
    section: "PRIMARY",
  },
  {
    key: "staff",
    label: "Staff & HR",
    permission: "staff:view",
    section: "PRIMARY",
  },
  {
    key: "ledger",
    label: "Accounting & Ledger",
    permission: "accounting:ledger:view",
    section: "PRIMARY",
  },
  {
    key: "users",
    label: "Logins & Access",
    permission: "users:manage",
    section: "PRIMARY",
  },
  {
    key: "branding",
    label: "School Branding",
    permission: "settings:manage",
    section: "SYSTEM",
  },
  {
    key: "billing",
    label: "Plan & Billing",
    permission: "billing:manage",
    section: "SYSTEM",
  },
  { key: "about", label: "About", section: "SYSTEM" },
];
