"use client";

import React, { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Loader2,
  MapPin,
  Printer,
  RotateCcw,
  Trash2,
  Upload,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Button, Card, M3Select, StatusChip, ThemeToggle } from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { inputClass } from "@/components/exams/exam-api";
import { formatPkr } from "@/core/money";
import { PK_PROVINCES, PK_PROVINCES_AND_CITIES } from "@/lib/pk-locations";

interface PublicClass {
  id: string;
  name: string;
  monthlyTuitionMinor: number;
}
interface PublicSection {
  id: string;
  classId: string;
  name: string;
}
interface PublicStudyGroup {
  id: string;
  classId: string;
  name: string;
}
interface PublicClassSubject {
  classId: string;
  studyGroupId: string | null;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
}
interface PublicFeeStructure {
  classId: string;
  feeHeadId: string;
  feeHeadName: string;
  feeHeadCode: string;
  frequency: "MONTHLY" | "ANNUAL" | "ONE_TIME";
  amountMinor: number;
}

interface FormInfo {
  schoolName: string;
  logoUrl?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  note: string;
  classes: PublicClass[];
  sections: PublicSection[];
  studyGroups: PublicStudyGroup[];
  classSubjects: PublicClassSubject[];
  feeStructures: PublicFeeStructure[];
}

const EMPTY_FORM = {
  studentName: "",
  gender: "",
  dateOfBirth: "",
  bFormNo: "",
  classId: "",
  sectionId: "",
  studyGroupId: "",
  photoUrl: "",
  previousSchool: "",
  guardianName: "",
  guardianPhone: "",
  alternatePhone: "",
  guardianOccupation: "",
  guardianEmail: "",
  address: "",
  province: "",
  city: "",
  message: "",
  website: "", // honeypot
};

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MAX_PHOTO_DATA_URI_LEN = 165_000;
const PHOTO_DIM = 300;

async function optimizeStudentPhoto(source: File | HTMLVideoElement): Promise<string> {
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanupUrl: string | null = null;

  try {
    if (source instanceof File) {
      if (!["image/png", "image/jpeg", "image/webp"].includes(source.type)) {
        throw new Error("Please upload a PNG, JPEG, or WebP picture.");
      }
      if (source.size > MAX_PHOTO_BYTES) {
        throw new Error("Picture file is too large (max 5 MB before optimization).");
      }
      cleanupUrl = URL.createObjectURL(source);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("Could not read this picture."));
        el.src = cleanupUrl!;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
    } else {
      width = source.videoWidth;
      height = source.videoHeight;
      drawSource = source;
    }

    if (!width || !height) {
      throw new Error("Could not capture image dimensions.");
    }

    const scale = Math.min(1, PHOTO_DIM / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser canvas unavailable.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    let dataUri = canvas.toDataURL("image/jpeg", 0.84);
    if (dataUri.length > MAX_PHOTO_DATA_URI_LEN) {
      dataUri = canvas.toDataURL("image/jpeg", 0.65);
    }
    if (dataUri.length > MAX_PHOTO_DATA_URI_LEN) {
      throw new Error("Picture is still too large after compression. Try a smaller image.");
    }
    return dataUri;
  } finally {
    if (cleanupUrl) URL.revokeObjectURL(cleanupUrl);
  }
}

function SectionPill({
  icon,
  title,
}: {
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <div className="flex justify-center pt-2">
      <div className="inline-flex items-center gap-2 px-6 py-1.5 rounded-full bg-md-secondary text-md-on-secondary font-display text-sm font-bold tracking-wide shadow-xs">
        <span className="text-md-primary">{icon}</span>
        <span>{title}</span>
      </div>
    </div>
  );
}

const FREQ_LABEL: Record<PublicFeeStructure["frequency"], string> = {
  MONTHLY: "Monthly",
  ANNUAL: "Annual",
  ONE_TIME: "One-Time",
};

/**
 * Public Online Admission Form (`/apply/[slug]`)
 * Formal multi-section admission form with live class -> section -> study group ->
 * subjects & fee structure cascading, student photo upload + live camera snapshot,
 * and Pakistan province/city selectors.
 */
export default function ApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [info, setInfo] = useState<FormInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [f, setF] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // Camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    cameraWantedRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
    setCameraError("");
  }, []);

  const cameraWantedRef = useRef(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    return () => {
      cameraWantedRef.current = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoadError("");
    fetch(`/api/public/admissions/${encodeURIComponent(slug)}`, {
      cache: "no-store",
      signal: ctrl.signal,
    })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "This admission form isn't available.");
        const loaded = body as FormInfo;
        setInfo(loaded);
        document.title = `Online Admission Form — ${loaded.schoolName}`;
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        setLoadError((e as Error).message || "Could not load admission form.");
      });
    return () => ctrl.abort();
  }, [slug, reloadTick]);

  async function startCamera() {
    setCameraError("");
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera capture is not supported in this browser. Please upload a photo instead.");
      setCameraOpen(true);
      return;
    }
    cameraWantedRef.current = true;
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false,
      });
      if (!cameraWantedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      if (cameraWantedRef.current) {
        setCameraError("Could not access the camera. Check browser permissions or upload a photo.");
      }
    }
  }

  async function takeSnapshot() {
    if (!videoRef.current || !streamRef.current) return;
    try {
      const photoUrl = await optimizeStudentPhoto(videoRef.current);
      setF((prev) => ({ ...prev, photoUrl }));
      setErrors((prev) => ({ ...prev, photoUrl: "" }));
      stopCamera();
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : "Could not take snapshot.");
    }
  }

  async function handlePhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const photoUrl = await optimizeStudentPhoto(file);
      setF((prev) => ({ ...prev, photoUrl }));
      setErrors((prev) => ({ ...prev, photoUrl: "" }));
    } catch (err) {
      setErrors((prev) => ({
        ...prev,
        photoUrl: err instanceof Error ? err.message : "Invalid photo file.",
      }));
    }
  }

  // Cascading academic & fee data for the chosen class
  const classSections = useMemo(
    () => (info?.sections ?? []).filter((s) => s.classId === f.classId),
    [info?.sections, f.classId]
  );

  const classGroups = useMemo(
    () => (info?.studyGroups ?? []).filter((g) => g.classId === f.classId),
    [info?.studyGroups, f.classId]
  );

  const applicableSubjects = useMemo(() => {
    if (!f.classId || !info) return [];
    const seen = new Set<string>();
    return info.classSubjects.filter((cs) => {
      if (cs.classId !== f.classId) return false;
      if (cs.studyGroupId !== null && cs.studyGroupId !== f.studyGroupId) return false;
      if (seen.has(cs.subjectId)) return false;
      seen.add(cs.subjectId);
      return true;
    });
  }, [info, f.classId, f.studyGroupId]);

  const applicableFees = useMemo(() => {
    if (!f.classId || !info) return [];
    const rows = info.feeStructures.filter(
      (fs) => fs.classId === f.classId && fs.amountMinor > 0
    );
    if (rows.length > 0) return rows;
    const cls = info.classes.find((c) => c.id === f.classId);
    if (cls && cls.monthlyTuitionMinor > 0) {
      return [
        {
          classId: cls.id,
          feeHeadId: "tuition-fallback",
          feeHeadName: "Monthly Tuition Fee",
          feeHeadCode: "TUITION",
          frequency: "MONTHLY" as const,
          amountMinor: cls.monthlyTuitionMinor,
        },
      ];
    }
    return [];
  }, [info, f.classId]);

  const totalPayableMinor = useMemo(
    () => applicableFees.reduce((sum, item) => sum + item.amountMinor, 0),
    [applicableFees]
  );

  const provinceCities = useMemo(
    () => (f.province ? PK_PROVINCES_AND_CITIES[f.province] ?? [] : []),
    [f.province]
  );

  function handleClassChange(nextClassId: string) {
    const secs = (info?.sections ?? []).filter((s) => s.classId === nextClassId);
    const groups = (info?.studyGroups ?? []).filter((g) => g.classId === nextClassId);
    setF((prev) => ({
      ...prev,
      classId: nextClassId,
      sectionId: secs.length > 0 ? secs[0].id : "",
      studyGroupId: groups.length > 0 ? groups[0].id : "",
    }));
    setErrors((prev) => ({ ...prev, classId: "" }));
  }

  function handleReset() {
    stopCamera();
    setF(EMPTY_FORM);
    setErrors({});
  }

  const set =
    (k: keyof typeof EMPTY_FORM) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setF((prev) => ({ ...prev, [k]: e.target.value }));
      if (errors[k]) setErrors((prev) => ({ ...prev, [k]: "" }));
    };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.studentName.trim().length < 2) errs.studentName = "Enter the student's full name.";
    if (!f.gender) errs.gender = "Select gender.";
    if (!f.dateOfBirth) errs.dateOfBirth = "Enter date of birth.";
    if (info && info.classes.length > 0 && !f.classId) errs.classId = "Choose a class to apply.";
    if (f.guardianName.trim().length < 2) errs.guardianName = "Enter father / guardian's name.";
    if (f.guardianPhone.replace(/\D/g, "").length < 10) {
      errs.guardianPhone = "Enter a valid WhatsApp / mobile number (e.g. 0300-1234567).";
    }
    if (f.alternatePhone.trim() && f.alternatePhone.replace(/\D/g, "").length < 7) {
      errs.alternatePhone = "Enter a valid contact number or leave blank.";
    }
    if (f.guardianEmail.trim() && !/^\S+@\S+\.\S+$/.test(f.guardianEmail.trim())) {
      errs.guardianEmail = "Enter a valid email or leave blank.";
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setBusy(true);
    try {
      const r = await fetch(`/api/public/admissions/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: f.studentName.trim(),
          gender: f.gender || null,
          dateOfBirth: f.dateOfBirth || null,
          bFormNo: f.bFormNo.trim(),
          classId: f.classId || null,
          sectionId: f.sectionId || null,
          studyGroupId: f.studyGroupId || null,
          photoUrl: f.photoUrl,
          previousSchool: f.previousSchool.trim(),
          guardianName: f.guardianName.trim(),
          guardianPhone: f.guardianPhone.trim(),
          alternatePhone: f.alternatePhone.trim(),
          guardianOccupation: f.guardianOccupation.trim(),
          guardianEmail: f.guardianEmail.trim(),
          address: f.address.trim(),
          province: f.province,
          city: f.city,
          message: f.message.trim(),
          website: f.website,
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || "Couldn't submit the form. Please try again.");
      stopCamera();
      setDone(body.inquiryNo || "");
    } catch (err) {
      setErrors({ form: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const field = (
    label: string,
    key: keyof typeof EMPTY_FORM,
    input: React.ReactNode,
    opts?: { required?: boolean; hint?: string }
  ) => (
    <label className="block space-y-1.5 min-w-0">
      <span className="block text-xs font-semibold text-md-on-surface">
        {label}
        {opts?.required && <span className="text-md-error ml-1">*</span>}
      </span>
      {input}
      {opts?.hint && !errors[key] && (
        <span className="block text-[11px] text-md-on-surface-variant">{opts.hint}</span>
      )}
      {errors[key] && (
        <span className="block text-xs text-md-error font-medium">{errors[key]}</span>
      )}
    </label>
  );

  const selectedClassName = info?.classes.find((c) => c.id === f.classId)?.name;
  const selectedSectionName = classSections.find((s) => s.id === f.sectionId)?.name;
  const selectedGroupName = classGroups.find((g) => g.id === f.studyGroupId)?.name;
  const showPhotoSidebar = cameraOpen || Boolean(f.photoUrl);

  return (
    <main className="min-h-screen m3-expressive-canvas text-md-on-surface px-3 sm:px-6 py-6 sm:py-10">
      <div className="max-w-6xl mx-auto space-y-5">
        {loadError ? (
          <Card className="max-w-lg mx-auto text-center space-y-3">
            <h1 className="font-display text-xl font-bold">Admission Form Unavailable</h1>
            <p className="text-sm text-md-on-surface-variant" role="alert">
              {loadError} Please contact the school office directly.
            </p>
            <div className="pt-1">
              <Button variant="tonal" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
                Try Again
              </Button>
            </div>
          </Card>
        ) : !info ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-md-primary" aria-label="Loading" />
            <p className="text-sm text-md-on-surface-variant">Loading admission form…</p>
          </div>
        ) : done !== null ? (
          <Card className="print-root max-w-xl mx-auto text-center space-y-5 md-anim-rise">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-md-success-container text-md-on-success-container flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-extrabold">
                Application Submitted Successfully
              </h1>
              <p className="text-sm text-md-on-surface-variant">
                Thank you! <strong>{info.schoolName}</strong> has received your admission form and
                will contact you on <strong className="font-mono">{f.guardianPhone}</strong>.
              </p>
            </div>

            {done && (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-md-primary-container text-md-on-primary-container font-mono text-sm font-bold">
                Reference No: {done}
              </div>
            )}

            <div className="text-left rounded-2xl bg-md-surface-container-low border border-md-outline-variant/60 p-4 flex items-start gap-4">
              {f.photoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={f.photoUrl}
                  alt={f.studentName}
                  className="w-16 h-16 rounded-xl object-cover border border-md-outline-variant shrink-0"
                />
              )}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs flex-1 min-w-0">
                <div>
                  <dt className="text-md-on-surface-variant">Student</dt>
                  <dd className="font-semibold text-sm">{f.studentName}</dd>
                </div>
                <div>
                  <dt className="text-md-on-surface-variant">Father / Guardian</dt>
                  <dd className="font-semibold text-sm">{f.guardianName}</dd>
                </div>
                {selectedClassName && (
                  <div>
                    <dt className="text-md-on-surface-variant">Applied Class</dt>
                    <dd className="font-semibold">
                      {selectedClassName}
                      {selectedSectionName ? ` · Section ${selectedSectionName}` : ""}
                      {selectedGroupName ? ` (${selectedGroupName})` : ""}
                    </dd>
                  </div>
                )}
                {totalPayableMinor > 0 && (
                  <div>
                    <dt className="text-md-on-surface-variant">Estimated Fee Structure Total</dt>
                    <dd className="font-mono font-semibold">{formatPkr(totalPayableMinor)}</dd>
                  </div>
                )}
              </dl>
            </div>

            <div className="flex items-center justify-center flex-wrap gap-2.5 pt-1 print:hidden no-print">
              <Button
                variant="tonal"
                size="sm"
                icon={<Printer className="w-4 h-4" />}
                onClick={() => window.print()}
              >
                Print Receipt
              </Button>
              <Button
                variant="outlined"
                size="sm"
                onClick={() => {
                  setDone(null);
                  handleReset();
                }}
              >
                Submit Another Application
              </Button>
            </div>
          </Card>
        ) : (
          <div className="space-y-5 md-anim-rise">
            {/* Formal School Letterhead Header */}
            <Card className="p-0! overflow-hidden border border-md-outline-variant/80">
              <div className="p-5 sm:p-6 bg-md-surface-container-lowest flex items-center justify-between gap-4">
                <div className="hidden sm:flex shrink-0">
                  {info.logoUrl ? (
                    <BrandLogo logoUrl={info.logoUrl} alt={info.schoolName} size={64} className="shadow-xs" />
                  ) : (
                    <div className="w-16" />
                  )}
                </div>

                <div className="flex-1 text-center space-y-1 min-w-0">
                  {info.logoUrl && (
                    <div className="sm:hidden flex justify-center mb-2">
                      <BrandLogo logoUrl={info.logoUrl} alt={info.schoolName} size={56} className="shadow-xs" />
                    </div>
                  )}
                  <h1 className="font-display text-xl sm:text-2xl md:text-3xl font-extrabold uppercase tracking-tight text-md-on-surface">
                    {info.schoolName}
                  </h1>
                  {info.schoolAddress && (
                    <p className="text-xs sm:text-sm text-md-on-surface-variant">
                      {info.schoolAddress}
                    </p>
                  )}
                  {info.schoolPhone && (
                    <p className="text-xs font-mono text-md-on-surface-variant">
                      Contact: {info.schoolPhone}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {info.logoUrl && (
                    <div className="hidden sm:flex">
                      <BrandLogo logoUrl={info.logoUrl} alt={info.schoolName} size={64} className="shadow-xs" />
                    </div>
                  )}
                  <div className="print:hidden">
                    <ThemeToggle />
                  </div>
                </div>
              </div>

              <div className="py-2.5 px-4 bg-md-secondary text-md-on-secondary text-center border-t border-md-outline-variant/40">
                <span className="font-display text-sm sm:text-base font-extrabold uppercase tracking-[0.14em]">
                  Online Admission Form
                </span>
              </div>
            </Card>

            {info.note && (
              <div className="rounded-2xl bg-md-primary-container/70 text-md-on-primary-container border border-md-primary/25 px-5 py-3.5 text-sm whitespace-pre-wrap">
                {info.note}
              </div>
            )}

            {/* Main Single-Page Admission Card */}
            <Card className="p-0! overflow-hidden">
              <form onSubmit={submit} noValidate>
                <div className="p-5 sm:p-8 flex flex-col xl:flex-row gap-6">
                  {/* Left Main Form Area */}
                  <div className="flex-1 min-w-0 space-y-6">
                    {/* SECTION 1: STUDENT INFO */}
                    <section className="space-y-4">
                      <SectionPill icon={<User className="w-4 h-4" />} title="Student Info" />

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {field(
                          "Full Name",
                          "studentName",
                          <input
                            autoComplete="off"
                            value={f.studentName}
                            maxLength={120}
                            placeholder="Enter student full name"
                            onChange={set("studentName")}
                            className={`${inputClass} w-full`}
                          />,
                          { required: true }
                        )}

                        {field(
                          "Gender",
                          "gender",
                          <M3Select
                            ariaLabel="Gender"
                            value={f.gender}
                            onChange={(v) => {
                              setF((prev) => ({ ...prev, gender: v }));
                              setErrors((prev) => ({ ...prev, gender: "" }));
                            }}
                            options={[
                              { value: "", label: "- Select -" },
                              { value: "MALE", label: "Male" },
                              { value: "FEMALE", label: "Female" },
                            ]}
                          />,
                          { required: true }
                        )}

                        {field(
                          "Date of Birth",
                          "dateOfBirth",
                          <input
                            type="date"
                            value={f.dateOfBirth}
                            onChange={set("dateOfBirth")}
                            className={`${inputClass} w-full`}
                          />,
                          { required: true }
                        )}

                        {field(
                          "CNIC / B-Form No.",
                          "bFormNo",
                          <input
                            value={f.bFormNo}
                            maxLength={40}
                            placeholder="35202-1234567-1"
                            onChange={set("bFormNo")}
                            className={`${inputClass} w-full font-mono`}
                          />
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
                        {field(
                          "Choose Class to Apply",
                          "classId",
                          <M3Select
                            ariaLabel="Choose Class to Apply"
                            value={f.classId}
                            onChange={handleClassChange}
                            options={[
                              { value: "", label: "- Select Class -" },
                              ...info.classes.map((c) => ({ value: c.id, label: c.name })),
                            ]}
                          />,
                          { required: info.classes.length > 0 }
                        )}

                        {field(
                          "Student Section",
                          "sectionId",
                          <M3Select
                            ariaLabel="Student Section"
                            value={f.sectionId}
                            disabled={!f.classId || classSections.length === 0}
                            onChange={(v) => setF((prev) => ({ ...prev, sectionId: v }))}
                            options={
                              !f.classId
                                ? [{ value: "", label: "- Select class first -" }]
                                : classSections.length === 0
                                ? [{ value: "", label: "Assigned by office" }]
                                : classSections.map((s) => ({ value: s.id, label: s.name }))
                            }
                          />
                        )}

                        {field(
                          "Choose Study Group",
                          "studyGroupId",
                          <M3Select
                            ariaLabel="Choose Study Group"
                            value={f.studyGroupId}
                            disabled={!f.classId || classGroups.length === 0}
                            onChange={(v) => setF((prev) => ({ ...prev, studyGroupId: v }))}
                            options={
                              !f.classId
                                ? [{ value: "", label: "- Select class first -" }]
                                : classGroups.length === 0
                                ? [{ value: "", label: "General (No groups)" }]
                                : classGroups.map((g) => ({ value: g.id, label: g.name }))
                            }
                          />
                        )}

                        {/* Picture Upload + Camera Capture */}
                        <div className="space-y-1.5 min-w-0">
                          <span className="block text-xs font-semibold text-md-on-surface">
                            Upload Picture
                          </span>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handlePhotoFile}
                            className="hidden"
                          />
                          <div className="flex items-center flex-wrap gap-2">
                            <Button
                              variant="outlined"
                              size="sm"
                              icon={<Upload className="w-3.5 h-3.5" />}
                              onClick={() => fileInputRef.current?.click()}
                            >
                              {f.photoUrl ? "Change" : "Choose File"}
                            </Button>
                            <button
                              type="button"
                              onClick={() => (cameraOpen ? stopCamera() : void startCamera())}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-md-primary hover:underline whitespace-nowrap"
                            >
                              <Camera className="w-3.5 h-3.5 shrink-0" />
                              <span>{cameraOpen ? "Close Camera" : "Capture Via Camera »"}</span>
                            </button>
                          </div>
                          <span className="block text-[11px] text-md-on-surface-variant">
                            Auto-sized to 300×300px (PNG/JPEG/WebP, &lt;100 KB)
                          </span>
                          {errors.photoUrl && (
                            <span className="block text-xs text-md-error font-medium">
                              {errors.photoUrl}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {field(
                          "Previous School (if any)",
                          "previousSchool",
                          <input
                            value={f.previousSchool}
                            maxLength={160}
                            placeholder="Name of previous school (optional)"
                            onChange={set("previousSchool")}
                            className={`${inputClass} w-full`}
                          />
                        )}
                      </div>
                    </section>

                    <div className="border-t border-md-divider" />

                    {/* SECTION 2: PARENT INFO */}
                    <section className="space-y-4">
                      <SectionPill icon={<Users className="w-4 h-4" />} title="Parent Info" />

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {field(
                          "Father / Guardian Name",
                          "guardianName",
                          <input
                            autoComplete="name"
                            value={f.guardianName}
                            maxLength={120}
                            placeholder="Enter father / guardian name"
                            onChange={set("guardianName")}
                            className={`${inputClass} w-full`}
                          />,
                          { required: true }
                        )}

                        {field(
                          "WhatsApp / Contact Number",
                          "guardianPhone",
                          <input
                            type="tel"
                            autoComplete="tel"
                            inputMode="tel"
                            value={f.guardianPhone}
                            maxLength={30}
                            placeholder="0300-1234567"
                            onChange={set("guardianPhone")}
                            className={`${inputClass} w-full font-mono`}
                          />,
                          { required: true }
                        )}

                        {field(
                          "Alternative / Emergency Contact",
                          "alternatePhone",
                          <input
                            type="tel"
                            inputMode="tel"
                            value={f.alternatePhone}
                            maxLength={30}
                            placeholder="03XX-XXXXXXX"
                            onChange={set("alternatePhone")}
                            className={`${inputClass} w-full font-mono`}
                          />,
                          { hint: "(Optional)" }
                        )}

                        {field(
                          "Father Occupation",
                          "guardianOccupation",
                          <input
                            value={f.guardianOccupation}
                            maxLength={100}
                            placeholder="e.g. Business, Teacher, Engineer"
                            onChange={set("guardianOccupation")}
                            className={`${inputClass} w-full`}
                          />
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {field(
                          "Email Address",
                          "guardianEmail",
                          <input
                            type="email"
                            autoComplete="email"
                            value={f.guardianEmail}
                            maxLength={120}
                            placeholder="parent@example.com (optional)"
                            onChange={set("guardianEmail")}
                            className={`${inputClass} w-full`}
                          />
                        )}
                        {field(
                          "Additional Notes / Message",
                          "message",
                          <input
                            value={f.message}
                            maxLength={1000}
                            placeholder="Any medical note, transport request, or message (optional)"
                            onChange={set("message")}
                            className={`${inputClass} w-full`}
                          />
                        )}
                      </div>
                    </section>

                    <div className="border-t border-md-divider" />

                    {/* SECTION 3: ADDRESS INFO */}
                    <section className="space-y-4">
                      <SectionPill icon={<MapPin className="w-4 h-4" />} title="Address Info" />

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        {field(
                          "Current Residence Address",
                          "address",
                          <input
                            autoComplete="street-address"
                            value={f.address}
                            maxLength={300}
                            placeholder="House / Street / Sector / Mohallah"
                            onChange={set("address")}
                            className={`${inputClass} w-full`}
                          />
                        )}

                        {field(
                          "Choose Province",
                          "province",
                          <M3Select
                            ariaLabel="Choose Province"
                            value={f.province}
                            onChange={(v) =>
                              setF((prev) => ({ ...prev, province: v, city: "" }))
                            }
                            options={[
                              { value: "", label: "- Select Province -" },
                              ...PK_PROVINCES.map((p) => ({ value: p, label: p })),
                            ]}
                          />
                        )}

                        {field(
                          "Choose City",
                          "city",
                          <M3Select
                            ariaLabel="Choose City"
                            value={f.city}
                            disabled={!f.province}
                            onChange={(v) => setF((prev) => ({ ...prev, city: v }))}
                            options={
                              !f.province
                                ? [{ value: "", label: "- Select province first -" }]
                                : [
                                    { value: "", label: "- Select City -" },
                                    ...provinceCities.map((c) => ({ value: c, label: c })),
                                  ]
                            }
                          />
                        )}
                      </div>
                    </section>

                    <div className="border-t border-md-divider" />

                    {/* SECTION 4: SUBJECTS INFO */}
                    <section className="space-y-4">
                      <SectionPill icon={<BookOpen className="w-4 h-4" />} title="Subjects Info" />

                      {!f.classId ? (
                        <p className="text-xs text-center text-md-on-surface-variant py-2">
                          Choose a class above to view the subjects offered.
                        </p>
                      ) : applicableSubjects.length === 0 ? (
                        <p className="text-xs text-center text-md-on-surface-variant py-2">
                          Subjects for <strong>{selectedClassName}</strong> will be confirmed by the
                          school office.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                          {applicableSubjects.map((sub) => (
                            <div
                              key={sub.subjectId}
                              className="flex items-center gap-2 px-3 py-2 rounded-xl bg-md-surface-container-low border border-md-outline-variant/60 text-xs font-semibold text-md-on-surface"
                            >
                              <span className="w-4 h-4 rounded-full bg-md-primary-container text-md-on-primary-container flex items-center justify-center shrink-0">
                                <Check className="w-3 h-3" strokeWidth={2.5} />
                              </span>
                              <span className="truncate">{sub.subjectName}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <div className="border-t border-md-divider" />

                    {/* SECTION 5: FEE STRUCTURE */}
                    <section className="space-y-4">
                      <SectionPill icon={<Wallet className="w-4 h-4" />} title="Fee Structure" />

                      {!f.classId ? (
                        <p className="text-xs text-center text-md-on-surface-variant py-2">
                          Choose a class above to view the applicable fee structure.
                        </p>
                      ) : applicableFees.length === 0 ? (
                        <p className="text-xs text-center text-md-on-surface-variant py-2">
                          Fee details for <strong>{selectedClassName}</strong> are provided by the
                          school office at admission.
                        </p>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {applicableFees.map((fee) => (
                              <div
                                key={`${fee.feeHeadId}-${fee.frequency}`}
                                className="rounded-2xl bg-md-surface-container-low border border-md-outline-variant/80 p-3.5 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-md-on-surface truncate">
                                    {fee.feeHeadName}
                                  </span>
                                  <StatusChip
                                    label={FREQ_LABEL[fee.frequency]}
                                    variant={fee.frequency === "MONTHLY" ? "primary" : "neutral"}
                                  />
                                </div>
                                <div className="font-mono text-base font-bold text-md-on-surface tabular-nums">
                                  {formatPkr(fee.amountMinor)}
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-center">
                            <div className="inline-flex items-center gap-3 px-6 py-2.5 rounded-full bg-md-primary-container text-md-on-primary-container">
                              <span className="text-xs font-semibold uppercase tracking-wider">
                                Total Payable
                              </span>
                              <span className="font-mono text-lg font-extrabold tabular-nums">
                                {formatPkr(totalPayableMinor)}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </section>
                  </div>

                  {/* Right Photo & Camera Capture Sidebar (opens when camera active or photo uploaded) */}
                  {showPhotoSidebar && (
                    <aside className="xl:w-64 shrink-0 space-y-4 xl:border-l xl:border-md-divider xl:pl-6">
                      <div className="space-y-2 text-center">
                        <div className="text-xs font-semibold uppercase tracking-wider text-md-on-surface-variant">
                          Student Picture
                        </div>
                        <div className="w-40 h-40 mx-auto rounded-2xl overflow-hidden bg-md-surface-container-low border border-md-outline-variant flex items-center justify-center">
                          {f.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={f.photoUrl}
                              alt="Student preview"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <User className="w-16 h-16 text-md-on-surface-variant/40" />
                          )}
                        </div>
                        {f.photoUrl && (
                          <Button
                            variant="text"
                            size="sm"
                            icon={<Trash2 className="w-3.5 h-3.5" />}
                            onClick={() => setF((prev) => ({ ...prev, photoUrl: "" }))}
                          >
                            Remove Picture
                          </Button>
                        )}
                      </div>

                      {cameraOpen && (
                        <div className="space-y-2.5 text-center p-3 rounded-2xl bg-md-surface-container-low border border-md-outline-variant/80">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold">Live Camera</span>
                            <button
                              type="button"
                              aria-label="Close camera"
                              onClick={stopCamera}
                              className="p-1 rounded-full hover:bg-md-surface-container-high"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {cameraError ? (
                            <p className="text-xs text-md-error">{cameraError}</p>
                          ) : (
                            <>
                              <video
                                ref={videoRef}
                                autoPlay
                                playsInline
                                muted
                                className="w-full aspect-square rounded-xl bg-black object-cover"
                              />
                              <Button
                                variant="filled"
                                size="sm"
                                className="w-full"
                                icon={<Camera className="w-4 h-4" />}
                                onClick={takeSnapshot}
                              >
                                Take Snapshot
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </aside>
                  )}
                </div>

                {/* Honeypot */}
                <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden">
                  <label>
                    Website
                    <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} />
                  </label>
                </div>

                {errors.form && (
                  <div className="px-5 sm:px-8 pb-4">
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-md-error-container text-md-on-error-container text-sm font-medium text-center"
                    >
                      {errors.form}
                    </div>
                  </div>
                )}

                {/* Form Action Footer */}
                <div className="px-5 sm:px-8 py-4 bg-md-surface-container-low border-t border-md-divider flex items-center justify-center flex-wrap gap-3">
                  <Button
                    variant="filled"
                    type="submit"
                    size="lg"
                    disabled={busy}
                    icon={
                      busy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )
                    }
                  >
                    {busy ? "Submitting…" : "Submit Form"}
                  </Button>
                  <Button
                    variant="outlined"
                    size="lg"
                    disabled={busy}
                    icon={<RotateCcw className="w-4 h-4" />}
                    onClick={handleReset}
                  >
                    Reset
                  </Button>
                </div>
              </form>
            </Card>

            <p className="text-xs text-md-on-surface-variant text-center">
              Your details are transmitted securely and shared only with {info.schoolName}.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
