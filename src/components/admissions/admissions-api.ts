"use client";

export { examApi as admApi, inputClass, textareaClass } from "@/components/exams/exam-api";

export type InquiryStatus = "NEW" | "FOLLOW_UP" | "VISITED" | "TEST" | "ADMITTED" | "CLOSED";
export type InquirySource = "WALK_IN" | "PHONE" | "ONLINE" | "REFERRAL" | "SOCIAL" | "OTHER";

export const STATUS_LABEL: Record<InquiryStatus, string> = {
  NEW: "New",
  FOLLOW_UP: "Following up",
  VISITED: "Visited school",
  TEST: "Admission test",
  ADMITTED: "Admitted",
  CLOSED: "Not joining",
};
export const STATUS_VARIANT: Record<InquiryStatus, "primary" | "warning" | "success" | "neutral" | "error"> = {
  NEW: "primary",
  FOLLOW_UP: "warning",
  VISITED: "warning",
  TEST: "warning",
  ADMITTED: "success",
  CLOSED: "neutral",
};
export const SOURCE_LABEL: Record<InquirySource, string> = {
  WALK_IN: "Walk-in",
  PHONE: "Phone call",
  ONLINE: "Online form",
  REFERRAL: "Referral",
  SOCIAL: "Social media",
  OTHER: "Other",
};

export interface Inquiry {
  id: string;
  inquiryNo: string;
  studentName: string;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  dateOfBirth: string | null;
  bFormNo?: string;
  classId: string | null;
  className: string | null;
  sectionId?: string | null;
  studyGroupId?: string | null;
  studyGroupName?: string | null;
  photoUrl?: string;
  previousSchool: string;
  guardianName: string;
  guardianPhone: string;
  alternatePhone?: string;
  guardianOccupation?: string;
  guardianEmail: string;
  address: string;
  province?: string;
  city?: string;
  source: InquirySource;
  status: InquiryStatus;
  nextFollowUp: string | null;
  notes: string;
  admittedStudentId: string | null;
  followUps: number;
  createdAt: string;
}

export interface FamilyMatch {
  guardianId: string;
  familyCode: string;
  fullName: string;
  phone: string;
  children: string[];
}

export const todayIso = () => new Date().toISOString().slice(0, 10);
