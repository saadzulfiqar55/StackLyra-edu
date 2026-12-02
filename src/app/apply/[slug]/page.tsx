"use client";

import React, { use, useEffect, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button, Card, M3Select } from "@/components/ui/m3";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { inputClass } from "@/components/exams/exam-api";

interface FormInfo {
  schoolName: string;
  logoUrl?: string;
  note: string;
  classes: Array<{ id: string; name: string }>;
}

const EMPTY = {
  studentName: "",
  gender: "",
  dateOfBirth: "",
  classId: "",
  previousSchool: "",
  guardianName: "",
  guardianPhone: "",
  guardianEmail: "",
  address: "",
  message: "",
  website: "", // honeypot, hidden from people
};

/** Public admission form a school shares with parents. No sign-in; it only creates an inquiry. */
export default function ApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const [info, setInfo] = useState<FormInfo | null>(null);
  const [loadError, setLoadError] = useState("");
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/public/admissions/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "This admission form isn't available.");
        setInfo(body as FormInfo);
      })
      .catch((e) => setLoadError((e as Error).message));
  }, [slug]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.studentName.trim().length < 2) errs.studentName = "Enter the child's name.";
    if (f.guardianName.trim().length < 2) errs.guardianName = "Enter your name.";
    if (f.guardianPhone.replace(/\D/g, "").length < 10) errs.guardianPhone = "Enter a valid mobile number, e.g. 0300-1234567.";
    if (f.guardianEmail && !/^\S+@\S+\.\S+$/.test(f.guardianEmail)) errs.guardianEmail = "Enter a valid email or leave it empty.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r = await fetch(`/api/public/admissions/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, gender: f.gender || null, classId: f.classId || null }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || "Couldn't send the form. Please try again.");
      setDone(body.inquiryNo || "");
    } catch (err) {
      setErrors({ form: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const field = (label: string, key: keyof typeof EMPTY, input: React.ReactNode) => (
    <label className="block text-sm space-y-1">
      <span className="text-md-on-surface-variant">{label}</span>
      {input}
      {errors[key] && <span className="text-xs text-md-error">{errors[key]}</span>}
    </label>
  );

  return (
    <main className="min-h-screen bg-md-surface px-4 py-8 sm:py-12">
      <div className="max-w-xl mx-auto space-y-5">
        {loadError ? (
          <Card className="text-center space-y-2">
            <h1 className="text-lg font-semibold">Admission form unavailable</h1>
            <p className="text-sm text-md-on-surface-variant">{loadError} Please contact the school directly.</p>
          </Card>
        ) : !info ? (
          <div className="flex justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-md-primary" aria-label="Loading" />
          </div>
        ) : done !== null ? (
          <Card className="text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 mx-auto text-md-success" />
            <h1 className="text-lg font-semibold">Thank you, your application has been sent</h1>
            <p className="text-sm text-md-on-surface-variant">
              {info.schoolName} will contact you on {f.guardianPhone}.{done ? ` Your reference number is ${done}.` : ""}
            </p>
          </Card>
        ) : (
          <>
            <header className="text-center space-y-2 flex flex-col items-center">
              {info.logoUrl && (
                <BrandLogo logoUrl={info.logoUrl} alt={info.schoolName} size={56} className="shadow-xs" />
              )}
              <div className="space-y-1">
                <p className="text-xs uppercase tracking-wider text-md-on-surface-variant">Admission form</p>
                <h1 className="font-display text-2xl font-bold text-md-on-surface">{info.schoolName}</h1>
              </div>
            </header>
            {info.note && <p className="text-sm rounded-2xl bg-md-secondary-container text-md-on-secondary-container p-4 whitespace-pre-wrap">{info.note}</p>}
            <Card>
              <form onSubmit={submit} className="space-y-4" noValidate>
                <h2 className="text-base font-semibold">Child</h2>
                {field("Child's full name *", "studentName", <input autoComplete="off" value={f.studentName} maxLength={120} onChange={set("studentName")} className={`${inputClass} w-full`} />)}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {field(
                    "Gender",
                    "gender",
                    <M3Select
                      ariaLabel="Gender"
                      value={f.gender}
                      onChange={(v) => setF({ ...f, gender: v })}
                      options={[
                        { value: "", label: "Choose…" },
                        { value: "MALE", label: "Boy" },
                        { value: "FEMALE", label: "Girl" },
                      ]}
                    />
                  )}
                  {field("Date of birth", "dateOfBirth", <input type="date" value={f.dateOfBirth} onChange={set("dateOfBirth")} className={`${inputClass} w-full`} />)}
                </div>
                {field(
                  "Class applying for",
                  "classId",
                  <M3Select ariaLabel="Class" value={f.classId} onChange={(v) => setF({ ...f, classId: v })} options={[{ value: "", label: "Choose…" }, ...info.classes.map((c) => ({ value: c.id, label: c.name }))]} />
                )}
                {field("Previous school (if any)", "previousSchool", <input value={f.previousSchool} maxLength={160} onChange={set("previousSchool")} className={`${inputClass} w-full`} />)}

                <h2 className="text-base font-semibold pt-2">Parent / guardian</h2>
                {field("Your name *", "guardianName", <input autoComplete="name" value={f.guardianName} maxLength={120} onChange={set("guardianName")} className={`${inputClass} w-full`} />)}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {field("Mobile / WhatsApp *", "guardianPhone", <input type="tel" autoComplete="tel" inputMode="tel" placeholder="0300-1234567" value={f.guardianPhone} maxLength={30} onChange={set("guardianPhone")} className={`${inputClass} w-full`} />)}
                  {field("Email", "guardianEmail", <input type="email" autoComplete="email" value={f.guardianEmail} maxLength={120} onChange={set("guardianEmail")} className={`${inputClass} w-full`} />)}
                </div>
                {field("Address", "address", <input autoComplete="street-address" value={f.address} maxLength={300} onChange={set("address")} className={`${inputClass} w-full`} />)}
                {field("Anything you'd like to tell us", "message", <textarea rows={3} value={f.message} maxLength={1000} onChange={set("message")} className={`${inputClass} w-full`} />)}
                <div aria-hidden className="absolute -left-[9999px] w-px h-px overflow-hidden">
                  <label>
                    Website
                    <input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} />
                  </label>
                </div>
                {errors.form && <p className="text-sm text-md-error font-medium" role="alert">{errors.form}</p>}
                <Button variant="filled" type="submit" disabled={busy} className="w-full">
                  {busy ? "Sending…" : "Send application"}
                </Button>
                <p className="text-xs text-md-on-surface-variant text-center">Your details are sent only to {info.schoolName}.</p>
              </form>
            </Card>
          </>
        )}
      </div>
    </main>
  );
}
