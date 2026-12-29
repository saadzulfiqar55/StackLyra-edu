"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Printer,
  RotateCcw,
  User,
  Wallet,
} from "lucide-react";
import { AlertBanner, Button, Card, StatusChip, ThemeToggle } from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import {
  CATEGORY_LABEL,
  DEPARTMENT_PRESETS,
  DESIGNATION_PRESETS,
  EMPLOYMENT_TYPE_LABEL,
  SHIFT_LABEL,
  fromRupeeInput,
  inputClass,
  pkr,
  textareaClass,
  todayIso,
  type EmploymentType,
  type StaffCategory,
  type StaffEducationEntry,
  type StaffExperienceEntry,
  type StaffGender,
  type StaffShift,
} from "@/components/staff/staff-api";
import {
  EducationHistoryEditor,
  ExperienceHistoryEditor,
  StaffPhotoPicker,
} from "@/components/staff/HrFormFields";

interface PublicHiringInfo {
  schoolName: string;
  logoUrl?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  note: string;
}

interface PublicFormState {
  fullName: string;
  fatherName: string;
  gender: StaffGender | "";
  dateOfBirth: string;
  cnic: string;
  phone: string;
  alternatePhone: string;
  email: string;
  address: string;
  photoUrl: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffCategory: StaffCategory;
  appliedDesignation: string;
  department: string;
  employmentType: EmploymentType;
  shift: StaffShift;
  subjectsSpecialty: string;
  availableFrom: string;
  highestQualification: string;
  educationHistory: StaffEducationEntry[];
  experienceYears: string;
  experienceHistory: StaffExperienceEntry[];
  expectedSalary: string;
  notes: string;
  website: string; // honeypot
}

const emptyPublicForm = (): PublicFormState => ({
  fullName: "",
  fatherName: "",
  gender: "",
  dateOfBirth: "",
  cnic: "",
  phone: "",
  alternatePhone: "",
  email: "",
  address: "",
  photoUrl: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  staffCategory: "TEACHING",
  appliedDesignation: "",
  department: "Academics",
  employmentType: "FULL_TIME",
  shift: "MORNING",
  subjectsSpecialty: "",
  availableFrom: todayIso(),
  highestQualification: "",
  educationHistory: [{ degree: "", institution: "", fieldOfStudy: "", year: "", grade: "" }],
  experienceYears: "0",
  experienceHistory: [],
  expectedSalary: "",
  notes: "",
  website: "",
});

export default function PublicHiringPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [info, setInfo] = useState<PublicHiringInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState<PublicFormState>(emptyPublicForm);
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [submitted, setSubmitted] = useState<{
    applicationNo: string;
    submittedAt: string;
    snapshot: PublicFormState;
  } | null>(null);

  const loadAbortRef = React.useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    loadAbortRef.current?.abort();
    const ctrl = new AbortController();
    loadAbortRef.current = ctrl;
    setLoadError("");
    try {
      const res = await fetch(`/api/public/hiring/${encodeURIComponent(slug)}`, {
        cache: "no-store",
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as PublicHiringInfo & { error?: string };
      if (!res.ok) throw new Error(data?.error || "Hiring form is currently unavailable.");
      setInfo(data);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      setLoadError((e as Error).message || "Hiring form not found.");
    }
  }, [slug]);

  useEffect(() => {
    void load();
    return () => loadAbortRef.current?.abort();
  }, [load]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError("");
    const expectedMinor = fromRupeeInput(form.expectedSalary);
    if (Number.isNaN(expectedMinor)) {
      setSubmitError("Enter a valid expected monthly salary in PKR.");
      return;
    }
    const expYears = Number(form.experienceYears);
    if (!Number.isFinite(expYears) || expYears < 0 || expYears > 70) {
      setSubmitError("Enter valid years of experience (0–70).");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/public/hiring/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          fatherName: form.fatherName.trim(),
          gender: form.gender || null,
          dateOfBirth: form.dateOfBirth || null,
          cnic: form.cnic.trim(),
          phone: form.phone.trim(),
          alternatePhone: form.alternatePhone.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          photoUrl: form.photoUrl,
          emergencyContactName: form.emergencyContactName.trim(),
          emergencyContactPhone: form.emergencyContactPhone.trim(),
          staffCategory: form.staffCategory,
          appliedDesignation: form.appliedDesignation.trim(),
          department: form.department.trim(),
          employmentType: form.employmentType,
          shift: form.shift,
          subjectsSpecialty: form.subjectsSpecialty.trim(),
          availableFrom: form.availableFrom || null,
          highestQualification: form.highestQualification.trim(),
          educationHistory: form.educationHistory,
          experienceYears: expYears,
          experienceHistory: form.experienceHistory,
          expectedSalaryMinor: expectedMinor,
          notes: form.notes.trim(),
          website: form.website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { applicationNo?: string; error?: string };
      if (!res.ok) throw new Error(data?.error || "Could not submit your application.");
      setSubmitted({
        applicationNo: data.applicationNo || "RECEIVED",
        submittedAt: new Date().toLocaleDateString("en-PK", {
          year: "numeric",
          month: "short",
          day: "2-digit",
        }),
        snapshot: { ...form },
      });
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setSubmitError((err as Error).message || "Submission failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-md-surface flex items-center justify-center p-4">
        <Card className="max-w-md w-full text-center space-y-3 px-5 sm:px-6 py-8">
          <Briefcase className="w-10 h-10 text-md-on-surface-variant mx-auto" />
          <h1 className="text-lg font-bold">Job Application Form Unavailable</h1>
          <p className="text-sm text-md-on-surface-variant">{loadError}</p>
          <div className="pt-1">
            <Button variant="tonal" size="sm" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (!info) {
    return (
      <div className="min-h-screen bg-md-surface flex items-center justify-center p-4">
        <div className="flex items-center gap-2 text-sm text-md-on-surface-variant">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading hiring form…
        </div>
      </div>
    );
  }

  // A4 Printable Confirmation Screen
  if (submitted) {
    const s = submitted.snapshot;
    const expectedMinor = fromRupeeInput(s.expectedSalary) || 0;
    const validEdu = s.educationHistory.filter((x) => x.degree.trim() || x.institution.trim());
    const validExp = s.experienceHistory.filter((x) => x.organization.trim() || x.role.trim());
    return (
      <div className="min-h-screen bg-md-surface py-6 px-4 print:p-0">
        <div className="max-w-3xl mx-auto space-y-4 print:max-w-none print:space-y-3">
          <div className="no-print flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-md-success font-semibold text-sm">
              <CheckCircle2 className="w-5 h-5" /> Application submitted successfully!
            </div>
            <div className="flex gap-2">
              <Button
                variant="filled"
                size="sm"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.print()}
              >
                Print A4 Copy
              </Button>
              <Button
                variant="outlined"
                size="sm"
                icon={<RotateCcw className="w-4 h-4" />}
                onClick={() => {
                  setSubmitted(null);
                  setForm(emptyPublicForm());
                }}
              >
                Submit another
              </Button>
            </div>
          </div>

          <div className="print-root rounded-2xl bg-md-surface-container-lowest border border-md-outline-variant p-6 space-y-5 print:rounded-none print:border-0 print:p-0">
            <div className="flex items-start justify-between gap-4 border-b border-md-divider pb-4">
              <div className="flex items-center gap-3">
                {info.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={info.logoUrl} alt={info.schoolName} className="w-12 h-12 rounded-xl object-contain" />
                ) : (
                  <BrandLogo size={40} />
                )}
                <div>
                  <h1 className="text-xl font-bold">{info.schoolName}</h1>
                  <p className="text-xs text-md-on-surface-variant">
                    Staff & Teacher Job Application Confirmation
                  </p>
                  {(info.schoolAddress || info.schoolPhone) && (
                    <p className="text-xs text-md-on-surface-variant">
                      {[info.schoolAddress, info.schoolPhone].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-md-on-surface-variant">Application Ref</div>
                <div className="text-base font-bold font-mono">{submitted.applicationNo}</div>
                <div className="text-xs text-md-on-surface-variant">{submitted.submittedAt}</div>
              </div>
            </div>

            <div className="flex items-start gap-4">
              {s.photoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={s.photoUrl}
                  alt={s.fullName}
                  className="w-20 h-20 rounded-xl object-cover border border-md-outline-variant shrink-0"
                />
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs flex-1">
                <div><span className="text-md-on-surface-variant">Full Name:</span> <strong className="block">{s.fullName}</strong></div>
                <div><span className="text-md-on-surface-variant">Father / Husband:</span> <strong className="block">{s.fatherName || "—"}</strong></div>
                <div><span className="text-md-on-surface-variant">CNIC:</span> <strong className="block font-mono">{s.cnic || "—"}</strong></div>
                <div><span className="text-md-on-surface-variant">Phone:</span> <strong className="block">{s.phone}</strong></div>
                <div><span className="text-md-on-surface-variant">Email:</span> <strong className="block">{s.email || "—"}</strong></div>
                <div><span className="text-md-on-surface-variant">Gender / DOB:</span> <strong className="block">{s.gender || "—"} / {s.dateOfBirth || "—"}</strong></div>
                <div className="col-span-2 sm:col-span-3"><span className="text-md-on-surface-variant">Address:</span> <strong className="block">{s.address || "—"}</strong></div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 text-xs rounded-xl bg-md-surface-container-low p-3">
              <div><span className="text-md-on-surface-variant">Category</span><div className="font-semibold">{CATEGORY_LABEL[s.staffCategory]}</div></div>
              <div><span className="text-md-on-surface-variant">Position</span><div className="font-semibold">{s.appliedDesignation || "—"}</div></div>
              <div><span className="text-md-on-surface-variant">Department</span><div className="font-semibold">{s.department || "—"}</div></div>
              <div><span className="text-md-on-surface-variant">Type / Shift</span><div className="font-semibold">{EMPLOYMENT_TYPE_LABEL[s.employmentType]} · {SHIFT_LABEL[s.shift]}</div></div>
              <div><span className="text-md-on-surface-variant">Qualification</span><div className="font-semibold">{s.highestQualification || "—"}</div></div>
              <div><span className="text-md-on-surface-variant">Experience</span><div className="font-semibold">{s.experienceYears} yr(s)</div></div>
              <div><span className="text-md-on-surface-variant">Expected Salary</span><div className="font-semibold">{expectedMinor > 0 ? pkr(expectedMinor) : "Negotiable"}</div></div>
              <div><span className="text-md-on-surface-variant">Available From</span><div className="font-semibold">{s.availableFrom || "Immediate"}</div></div>
            </div>

            {validEdu.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold">Education &amp; Qualifications</div>
                <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border border-md-outline-variant">
                  <thead>
                    <tr className="bg-md-surface-container-low border-b border-md-outline-variant text-left">
                      <th className="p-2">Degree</th>
                      <th className="p-2">Major</th>
                      <th className="p-2">Institution</th>
                      <th className="p-2">Year</th>
                      <th className="p-2">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-outline-variant/60">
                    {validEdu.map((ed, i) => (
                      <tr key={i}>
                        <td className="p-2 font-medium">{ed.degree}</td>
                        <td className="p-2">{ed.fieldOfStudy || "—"}</td>
                        <td className="p-2">{ed.institution || "—"}</td>
                        <td className="p-2">{ed.year || "—"}</td>
                        <td className="p-2">{ed.grade || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {validExp.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold">Work &amp; Teaching Experience</div>
                <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full text-xs border border-md-outline-variant">
                  <thead>
                    <tr className="bg-md-surface-container-low border-b border-md-outline-variant text-left">
                      <th className="p-2">Organization</th>
                      <th className="p-2">Role</th>
                      <th className="p-2">Duration</th>
                      <th className="p-2">Responsibilities / Subjects</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-md-outline-variant/60">
                    {validExp.map((ex, i) => (
                      <tr key={i}>
                        <td className="p-2 font-medium">{ex.organization}</td>
                        <td className="p-2">{ex.role || "—"}</td>
                        <td className="p-2">{[ex.fromYear, ex.toYear].filter(Boolean).join(" – ") || "—"}</td>
                        <td className="p-2">{ex.highlights || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-md-divider flex justify-between text-xs text-md-on-surface-variant">
              <span>Applicant Signature: ________________________</span>
              <span>HR Office Verification: ________________________</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-md-surface py-6 px-4">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            {info.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={info.logoUrl}
                alt={info.schoolName}
                className="w-12 h-12 rounded-2xl object-contain bg-md-surface-container-low p-1 border border-md-outline-variant"
              />
            ) : (
              <BrandLogo size={42} />
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold">{info.schoolName}</h1>
                <StatusChip label="Now Hiring" variant="success" />
              </div>
              <p className="text-xs sm:text-sm text-md-on-surface-variant">
                Teachers & Staff Online Job Application Form
                {info.schoolPhone ? ` · ${info.schoolPhone}` : ""}
              </p>
            </div>
          </div>
          <ThemeToggle />
        </div>

        {info.note && (
          <AlertBanner tone="info" className="whitespace-pre-wrap">
            {info.note}
          </AlertBanner>
        )}

        <form onSubmit={onSubmit} className="space-y-5">
          {/* Honeypot */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            className="hidden"
            aria-hidden="true"
          />

          {/* 1. Position & Role */}
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Briefcase className="w-4 h-4 text-md-primary" /> 1. Position Applying For
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Category *</span>
                <select
                  value={form.staffCategory}
                  onChange={(e) => {
                    const cat = e.target.value as StaffCategory;
                    setForm({ ...form, staffCategory: cat, department: DEPARTMENT_PRESETS[cat][0] ?? "" });
                  }}
                  className={`${inputClass} w-full`}
                >
                  <option value="TEACHING">Teaching Faculty</option>
                  <option value="ADMIN">Administration</option>
                  <option value="SUPPORT">Support Staff</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Designation / Post *</span>
                <input
                  required
                  list="pub-hire-designations"
                  value={form.appliedDesignation}
                  maxLength={80}
                  placeholder="e.g. Science Teacher / Accountant"
                  onChange={(e) => setForm({ ...form, appliedDesignation: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="pub-hire-designations">
                  {DESIGNATION_PRESETS[form.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Department</span>
                <input
                  list="pub-hire-departments"
                  value={form.department}
                  maxLength={80}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  className={`${inputClass} w-full`}
                />
                <datalist id="pub-hire-departments">
                  {DEPARTMENT_PRESETS[form.staffCategory].map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Employment type</span>
                <select
                  value={form.employmentType}
                  onChange={(e) => setForm({ ...form, employmentType: e.target.value as EmploymentType })}
                  className={`${inputClass} w-full`}
                >
                  <option value="FULL_TIME">Full-time</option>
                  <option value="PART_TIME">Part-time</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="VISITING">Visiting</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Preferred shift</span>
                <select
                  value={form.shift}
                  onChange={(e) => setForm({ ...form, shift: e.target.value as StaffShift })}
                  className={`${inputClass} w-full`}
                >
                  <option value="MORNING">Morning</option>
                  <option value="EVENING">Evening</option>
                  <option value="FLEXIBLE">Flexible</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Available to join from</span>
                <input
                  type="date"
                  value={form.availableFrom}
                  onChange={(e) => setForm({ ...form, availableFrom: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1 sm:col-span-3">
                <span className="text-md-on-surface-variant">
                  {form.staffCategory === "TEACHING" ? "Subjects & classes you can teach" : "Key skills / area of expertise"}
                </span>
                <input
                  value={form.subjectsSpecialty}
                  maxLength={200}
                  placeholder={form.staffCategory === "TEACHING" ? "e.g. Physics, Mathematics (9th & 10th Matric)" : "e.g. MS Office, Fee Management, Lab Assistance"}
                  onChange={(e) => setForm({ ...form, subjectsSpecialty: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
          </Card>

          {/* 2. Personal Information */}
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <User className="w-4 h-4 text-md-primary" /> 2. Personal Information
            </div>
            <div className="space-y-1.5">
              <StaffPhotoPicker
                photoUrl={form.photoUrl}
                onChange={(photoUrl) => {
                  setPhotoError("");
                  setForm({ ...form, photoUrl });
                }}
                onError={(msg) => setPhotoError(msg)}
              />
              {photoError && (
                <p className="text-xs font-medium text-md-error" role="alert">
                  {photoError}
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Full name *</span>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Father / Husband name</span>
                <input
                  value={form.fatherName}
                  maxLength={120}
                  onChange={(e) => setForm({ ...form, fatherName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">CNIC</span>
                <input
                  value={form.cnic}
                  maxLength={20}
                  placeholder="12345-1234567-1"
                  onChange={(e) => setForm({ ...form, cnic: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Mobile / WhatsApp *</span>
                <input
                  required
                  value={form.phone}
                  maxLength={30}
                  placeholder="0300-1234567"
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Alternate phone</span>
                <input
                  value={form.alternatePhone}
                  maxLength={30}
                  onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Email</span>
                <input
                  type="email"
                  value={form.email}
                  maxLength={120}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Gender</span>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as StaffGender | "" })}
                  className={`${inputClass} w-full`}
                >
                  <option value="">Select</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Date of birth</span>
                <input
                  type="date"
                  value={form.dateOfBirth}
                  onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Emergency contact person</span>
                <input
                  value={form.emergencyContactName}
                  maxLength={120}
                  placeholder="Name & relation"
                  onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Emergency contact phone</span>
                <input
                  value={form.emergencyContactPhone}
                  maxLength={30}
                  placeholder="Phone number"
                  onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1 sm:col-span-2">
                <span className="text-md-on-surface-variant">Residential address</span>
                <input
                  value={form.address}
                  maxLength={300}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
          </Card>

          {/* 3. Education & Experience */}
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <GraduationCap className="w-4 h-4 text-md-primary" /> 3. Education & Work Experience
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Highest qualification *</span>
                <input
                  required
                  value={form.highestQualification}
                  maxLength={120}
                  placeholder="e.g. M.Phil Physics / BS CS / M.A English + B.Ed"
                  onChange={(e) => setForm({ ...form, highestQualification: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Total years of experience</span>
                <input
                  type="number"
                  min="0"
                  max="70"
                  step="0.5"
                  value={form.experienceYears}
                  onChange={(e) => setForm({ ...form, experienceYears: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
            <EducationHistoryEditor
              entries={form.educationHistory}
              onChange={(educationHistory) => setForm({ ...form, educationHistory })}
            />
            <ExperienceHistoryEditor
              entries={form.experienceHistory}
              onChange={(experienceHistory) => setForm({ ...form, experienceHistory })}
            />
          </Card>

          {/* 4. Salary Package & Cover Note */}
          <Card className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Wallet className="w-4 h-4 text-md-primary" /> 4. Expected Salary Package & Notes
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs space-y-1">
                <span className="text-md-on-surface-variant">Expected monthly salary (PKR)</span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={form.expectedSalary}
                  placeholder="e.g. 45000 (leave blank if negotiable)"
                  onChange={(e) => setForm({ ...form, expectedSalary: e.target.value })}
                  className={`${inputClass} w-full`}
                />
              </label>
            </div>
            <label className="block text-xs space-y-1">
              <span className="text-md-on-surface-variant">Brief introduction / additional notes</span>
              <textarea
                rows={3}
                maxLength={1500}
                value={form.notes}
                placeholder="Share teaching achievements, certifications, references, or preferred interview timing…"
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className={`${textareaClass} w-full`}
              />
            </label>
          </Card>

          {submitError && <AlertBanner tone="error">{submitError}</AlertBanner>}

          <div className="flex justify-end">
            <Button type="submit" variant="filled" disabled={busy}>
              {busy ? "Submitting application…" : "Submit Job Application"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
