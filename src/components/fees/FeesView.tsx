"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Banknote,
  FileDown,
  FileText,
  Paperclip,
  Pencil,
  Percent,
  Plus,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  OutlinedTextField,
  PageHeader,
  PaginationBar,
  SegmentedButton,
  StatusChip,
  mapStatusToChipVariant,
} from "@/components/ui/m3";
import { hasTenantPermission } from "@/core/auth/permissions";
import { formatPkr, fromMinorUnits } from "@/core/money";
import { formatStudentName } from "@/lib/student-name";
import { printThermal80mmReceipt } from "@/lib/print/thermal-receipt";
import { schoolTodayIso } from "@/core/time";
import {
  schoolInfoFromBootstrap,
  withPdfModule,
  type ChallanPdfItem,
  type PdfSchoolInfo,
} from "@/lib/pdf/school-info";
import FamiliesPanel from "./FamiliesPanel";
import StudentAccountPanel from "./StudentAccountPanel";
import LateFinesPanel from "./LateFinesPanel";
import DefaultersPanel from "./DefaultersPanel";
import {
  BankReceiptField,
  BankReceiptViewerModal,
  type BankReceiptAttachment,
} from "./BankReceiptField";
import type { WorkspaceBootstrapData } from "@/lib/workspace-types";

type FeeSubTab = "POS" | "CHALLANS" | "STRUCTURES" | "DEFAULTERS" | "FAMILIES" | "ACCOUNT" | "FINES";

export default function FeesView({
  data,
  onReload,
  onNotify,
  onEnqueueOffline,
  searchJump,
  onConsumeSearchJump,
}: {
  data: WorkspaceBootstrapData;
  onReload: () => Promise<void>;
  onNotify: (msg: string) => void;
  onEnqueueOffline: (item: {
    url: string;
    method: "POST";
    payload: Record<string, unknown>;
    idempotencyKey: string;
    label: string;
  }) => void;
  searchJump?: { query: string; nonce: number } | null;
  onConsumeSearchJump?: () => void;
}) {
  const [subTab, setSubTab] = useState<FeeSubTab>("POS");
  const [statusFilter, setStatusFilter] = useState("OPEN");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!searchJump?.query) return;
    setSubTab("POS");
    setStatusFilter("ALL");
    setSearch(searchJump.query);
    onConsumeSearchJump?.();
  }, [searchJump, onConsumeSearchJump]);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Fee Collection POS modal (accepts both bootstrap challans and older DefaulterChallanRow items)
  const [payChallan, setPayChallan] = useState<{
    id: string;
    challanNo: string;
    studentId: string;
    studentName?: string;
    admissionNo?: string;
    classSection?: string;
    balanceMinor: number;
  } | null>(null);
  const [payAmountPkr, setPayAmountPkr] = useState("");
  const [payMode, setPayMode] = useState<
    "CASH" | "IBFT" | "BANK_TRANSFER" | "CARD" | "CHEQUE" | "MOBILE_WALLET"
  >("CASH");
  const [payRef, setPayRef] = useState("");
  const [payBankReceipt, setPayBankReceipt] =
    useState<BankReceiptAttachment | null>(null);
  const [viewingReceiptPaymentId, setViewingReceiptPaymentId] = useState<
    string | null
  >(null);
  const [payIdempotencyKey, setPayIdempotencyKey] = useState("");
  const [receiptModal, setReceiptModal] = useState<{
    paymentId?: string;
    receiptNo: string;
    challanNo: string;
    studentName: string;
    admissionNo?: string;
    classSection?: string;
    amountMinor: number;
    paymentMode: string;
    referenceNo?: string;
    collectedAt: string;
    hasBankReceipt?: boolean;
  } | null>(null);

  // Edit / Void Challan
  const [editingChallan, setEditingChallan] = useState<
    WorkspaceBootstrapData["fees"]["challans"][number] | null
  >(null);
  const [editDueDate, setEditDueDate] = useState("");
  const [voidingChallan, setVoidingChallan] = useState<
    WorkspaceBootstrapData["fees"]["challans"][number] | null
  >(null);

  // Generate Challan form
  const currentMonth = schoolTodayIso().slice(0, 7);
  const defaultDue = `${currentMonth}-10`;
  const [billingMonth, setBillingMonth] = useState(currentMonth);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [genClassId, setGenClassId] = useState("ALL");

  // Fee Structure form & delete
  const [structClassId, setStructClassId] = useState(data.classes[0]?.id || "");
  const [structHeadId, setStructHeadId] = useState(
    data.fees.feeHeads[0]?.id || ""
  );
  const [structAmountPkr, setStructAmountPkr] = useState("0");
  const [structFreq, setStructFreq] = useState<
    "MONTHLY" | "ANNUAL" | "ONE_TIME"
  >("MONTHLY");
  const [deletingStructureId, setDeletingStructureId] = useState<string | null>(
    null
  );

  // Discount form, edit & delete
  const canManageDiscounts = hasTenantPermission(
    data.actor.role,
    "fees:discount:manage"
  );
  // Only offer actions the signed-in role can perform (the API enforces the same).
  const canCollectPayments = hasTenantPermission(data.actor.role, "fees:payment:collect");
  const canManageChallans = hasTenantPermission(data.actor.role, "fees:challan:generate");
  const canManageStructures = hasTenantPermission(data.actor.role, "fees:structure:manage");
  const [editingDiscount, setEditingDiscount] = useState<
    WorkspaceBootstrapData["fees"]["discounts"][number] | null
  >(null);
  const [deletingDiscountId, setDeletingDiscountId] = useState<string | null>(
    null
  );
  const [discStudentId, setDiscStudentId] = useState(
    data.students[0]?.id || ""
  );
  const [discType, setDiscType] = useState<"PERCENT" | "FIXED_PKR">("PERCENT");
  const [discValue, setDiscValue] = useState("10");
  const [discReason, setDiscReason] = useState("Merit Scholarship");

  const studentById = useMemo(
    () => new Map(data.students.map((s) => [s.id, s])),
    [data.students]
  );
  const classById = useMemo(
    () => new Map(data.classes.map((c) => [c.id, c])),
    [data.classes]
  );
  const headById = useMemo(
    () => new Map(data.fees.feeHeads.map((h) => [h.id, h])),
    [data.fees.feeHeads]
  );
  const challanById = useMemo(
    () => new Map(data.fees.challans.map((c) => [c.id, c])),
    [data.fees.challans]
  );
  const activePayments = useMemo(
    () => data.fees.payments.filter((p) => !p.isReversed),
    [data.fees.payments]
  );
  const latestPaymentByChallanId = useMemo(() => {
    const map = new Map<string, WorkspaceBootstrapData["fees"]["payments"][number]>();
    for (const p of activePayments) {
      const existing = map.get(p.challanId);
      if (!existing || (!existing.hasBankReceipt && p.hasBankReceipt)) {
        map.set(p.challanId, p);
      }
    }
    return map;
  }, [activePayments]);

  const [challansPage, setChallansPage] = useState(1);
  const [challansPageSize, setChallansPageSize] = useState(25);
  const [defaultersReloadNonce, setDefaultersReloadNonce] = useState(0);

  const visibleChallans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.fees.challans.filter((c) => {
      if (statusFilter === "OPEN") {
        if (c.status !== "UNPAID" && c.status !== "PARTIAL") return false;
      } else if (statusFilter !== "ALL" && c.status !== statusFilter) {
        return false;
      }
      if (q) {
        const stu = studentById.get(c.studentId);
        const hay = `${c.challanNo} ${c.billingMonth} ${stu ? formatStudentName(stu.firstName, stu.lastName, "") : ""} ${stu?.admissionNo || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.fees.challans, statusFilter, search, studentById]);

  useEffect(() => {
    setChallansPage(1);
  }, [statusFilter, search]);

  const pagedChallans = useMemo(() => {
    const start = (challansPage - 1) * challansPageSize;
    return visibleChallans.slice(start, start + challansPageSize);
  }, [visibleChallans, challansPage, challansPageSize]);

  const defaulters = useMemo(
    () =>
      data.fees.challans.filter(
        (c) => c.status === "UNPAID" || c.status === "PARTIAL"
      ),
    [data.fees.challans]
  );

  const schoolPdfInfo = useMemo(() => schoolInfoFromBootstrap(data), [data]);

  function toFallbackChallanPdfItem(
    c: WorkspaceBootstrapData["fees"]["challans"][number]
  ): ChallanPdfItem {
    const stu = studentById.get(c.studentId);
    return {
      id: c.id,
      challanNo: c.challanNo,
      billingMonth: c.billingMonth,
      issueDate: c.issueDate,
      dueDate: c.dueDate,
      status: c.status,
      grossAmountMinor: c.grossAmountMinor,
      discountMinor: c.discountMinor,
      lateFeeMinor: c.lateFeeMinor ?? 0,
      lateFeeWaivedMinor: c.lateFeeWaivedMinor ?? 0,
      netPayableMinor: c.netPayableMinor,
      paidMinor: c.paidMinor,
      balanceMinor: c.balanceMinor,
      student: {
        name: stu ? formatStudentName(stu.firstName, stu.lastName) : "Student",
        admissionNo: stu?.admissionNo ?? "",
        rollNumber: stu?.rollNumber ?? "",
        className: stu?.className ?? "",
        sectionName: stu?.sectionName ?? "",
      },
      guardian: {
        fullName: stu?.guardianName ?? "",
        phone: stu?.guardianPhone ?? "",
      },
      lines:
        c.lines.length > 0
          ? c.lines.map((l) => ({
              description: l.description,
              grossMinor: l.grossMinor,
              discountMinor: l.discountMinor,
              netMinor: l.netMinor,
            }))
          : [
              {
                description: `Monthly Fee (${c.billingMonth})`,
                grossMinor: c.grossAmountMinor,
                discountMinor: c.discountMinor,
                netMinor: c.netPayableMinor,
              },
            ],
    };
  }

  async function handleDownloadSingleChallanPdf(
    c: WorkspaceBootstrapData["fees"]["challans"][number]
  ) {
    setExportingPdf(true);
    try {
      let school = schoolPdfInfo;
      let list: ChallanPdfItem[] = [toFallbackChallanPdfItem(c)];
      let fromCache = false;
      try {
        const res = await fetch(`/api/tenant/fees/challans/export?id=${encodeURIComponent(c.id)}`);
        if (res.ok) {
          const json = (await res.json()) as { school: PdfSchoolInfo; challans: ChallanPdfItem[] };
          if (json.challans.length > 0) {
            school = json.school;
            list = json.challans;
          }
        }
      } catch {
        fromCache = true;
      }
      const ok = await withPdfModule(
        (pdf) => pdf.downloadFeeChallansPdf(school, list, `Challan-${c.challanNo}.pdf`),
        onNotify
      );
      if (ok) {
        onNotify(`Downloaded 3-copy PDF for ${c.challanNo}${fromCache ? " (offline cache)" : ""}.`);
      }
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleDownloadBatchChallansPdf(opts?: {
    billingMonth?: string;
    classId?: string;
    status?: string;
  }) {
    setExportingPdf(true);
    try {
      const qs = new URLSearchParams();
      if (opts?.billingMonth) qs.set("billingMonth", opts.billingMonth);
      if (opts?.classId && opts.classId !== "ALL") qs.set("classId", opts.classId);
      qs.set("status", opts?.status ?? statusFilter);
      if (!opts && search.trim()) qs.set("search", search.trim());

      try {
        const res = await fetch(`/api/tenant/fees/challans/export?${qs.toString()}`);
        const json = (await res.json().catch(() => ({}))) as {
          school?: PdfSchoolInfo;
          challans?: ChallanPdfItem[];
          error?: string;
        };
        if (!res.ok) {
          onNotify(json.error || `Failed to export challans PDF (HTTP ${res.status}).`);
          return;
        }
        const list = json.challans ?? [];
        if (list.length === 0) {
          onNotify("No matching challans found to export.");
          return;
        }
        const label = opts?.billingMonth || list[0]?.billingMonth || "Batch";
        const ok = await withPdfModule(
          (pdf) =>
            pdf.downloadFeeChallansPdf(
              json.school ?? schoolPdfInfo,
              list,
              `Fee-Challans-${label}-${list.length}.pdf`
            ),
          onNotify
        );
        if (ok) onNotify(`Downloaded ${list.length} 3-copy fee challan(s) as PDF.`);
      } catch {
        // Offline fallback only when exporting the current POS filter (never wrong-month fallback).
        if (!opts && visibleChallans.length > 0) {
          const ok = await withPdfModule(
            (pdf) =>
              pdf.downloadFeeChallansPdf(
                schoolPdfInfo,
                visibleChallans.map(toFallbackChallanPdfItem),
                `Fee-Challans-Batch-${visibleChallans.length}.pdf`
              ),
            onNotify
          );
          if (ok) onNotify(`Downloaded ${visibleChallans.length} challan(s) from offline cache.`);
        } else {
          onNotify("Could not export challans PDF. Check your connection and try again.");
        }
      }
    } finally {
      setExportingPdf(false);
    }
  }

  async function handleDownloadChallanRegisterPdf() {
    if (visibleChallans.length === 0) return;
    const ok = await withPdfModule(
      (pdf) =>
        pdf.downloadChallanRegisterPdf(
          schoolPdfInfo,
          visibleChallans.map((c) => {
            const stu = studentById.get(c.studentId);
            return {
              challanNo: c.challanNo,
              studentName: stu ? formatStudentName(stu.firstName, stu.lastName) : "Student",
              admissionNo: stu?.admissionNo ?? "",
              className: stu?.className ?? "",
              billingMonth: c.billingMonth,
              dueDate: c.dueDate,
              netPayableMinor: c.netPayableMinor,
              paidMinor: c.paidMinor,
              balanceMinor: c.balanceMinor,
              status: c.status,
            };
          }),
          `Filter: ${statusFilter}${search.trim() ? ` · Search: "${search.trim()}"` : ""}`
        ),
      onNotify
    );
    if (ok) onNotify(`Downloaded Challan Register PDF (${visibleChallans.length} challans).`);
  }

  async function handleGenerateChallans(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/fees/challans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          billingMonth,
          dueDate,
          classId: genClassId === "ALL" ? undefined : genClassId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        generated?: unknown[];
        skippedExisting?: number;
      };
      if (!res.ok) {
        onNotify(json.error || `Challan generation failed (HTTP ${res.status}).`);
        return;
      }
      await onReload();
      onNotify(
        `Generated ${json.generated?.length || 0} challans (skipped ${
          json.skippedExisting || 0
        } already billed).`
      );
      setSubTab("POS");
    } catch {
      onNotify("Network error while generating challans. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateChallan(e: React.FormEvent) {
    e.preventDefault();
    if (!editingChallan) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tenant/fees/challans/${editingChallan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dueDate: editDueDate }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to update challan (HTTP ${res.status}).`);
        return;
      }
      setEditingChallan(null);
      await onReload();
      onNotify(`Updated due date for ${editingChallan.challanNo}.`);
    } catch {
      onNotify("Network error while updating challan. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleVoidChallan() {
    if (!voidingChallan) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/tenant/fees/challans/${voidingChallan.id}?reason=Voided+from+Fee+Center`,
        { method: "DELETE" }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to void challan (HTTP ${res.status}).`);
        return;
      }
      setVoidingChallan(null);
      await onReload();
      setDefaultersReloadNonce((n) => n + 1);
      onNotify(
        `Voided ${voidingChallan.challanNo} and posted balanced ledger reversal.`
      );
    } catch {
      onNotify("Network error while voiding challan. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCollectPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payChallan) return;
    const idempotencyKey =
      payIdempotencyKey || `fee-${payChallan.id}-${Date.now()}`;
    const payload = {
      challanId: payChallan.id,
      amountPkr: Number(payAmountPkr),
      paymentMode: payMode,
      referenceNo: payRef,
      ...(payBankReceipt
        ? {
            bankReceiptUrl: payBankReceipt.dataUrl,
            bankReceiptName: payBankReceipt.fileName,
          }
        : {}),
      idempotencyKey,
    };

    const stu = studentById.get(payChallan.studentId);
    const stuName =
      payChallan.studentName ||
      (stu ? formatStudentName(stu.firstName, stu.lastName) : "Student");

    setSaving(true);
    try {
      let res: Response;
      try {
        res = await fetch("/api/tenant/fees/payments", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(payload),
        });
      } catch {
        onEnqueueOffline({
          url: "/api/tenant/fees/payments",
          method: "POST",
          payload,
          idempotencyKey,
          label: `Fee payment ${payChallan.challanNo} (${payAmountPkr} PKR)`,
        });
        setPayChallan(null);
        onNotify("Offline: fee collection queued safely in tenant outbox.");
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        payment?: {
          id: string;
          receiptNo: string;
          amountMinor: number;
          paymentMode: string;
          collectedAt: string;
          hasBankReceipt?: boolean;
        };
      };
      if (!res.ok || !json.payment) {
        onNotify(json.error || `Payment collection failed (HTTP ${res.status}).`);
        return;
      }
      const submittedRef = payRef.trim();
      setPayChallan(null);
      setPayRef("");
      setPayBankReceipt(null);
      setReceiptModal({
        paymentId: json.payment.id,
        receiptNo: json.payment.receiptNo,
        challanNo: payChallan.challanNo,
        studentName: stuName,
        admissionNo: payChallan.admissionNo ?? stu?.admissionNo,
        classSection:
          payChallan.classSection ||
          (stu
            ? [stu.className, stu.sectionName].filter(Boolean).join(" · ")
            : undefined),
        amountMinor: json.payment.amountMinor,
        paymentMode: json.payment.paymentMode,
        referenceNo: submittedRef || undefined,
        collectedAt: json.payment.collectedAt,
        hasBankReceipt: json.payment.hasBankReceipt,
      });
      await onReload().catch(() => undefined);
      setDefaultersReloadNonce((n) => n + 1);
      onNotify(
        `Collected ${formatPkr(json.payment.amountMinor)} (${
          json.payment.receiptNo
        }).`
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveStructure(e: React.FormEvent) {
    e.preventDefault();
    if (!structClassId || !structHeadId) return;
    const isAllClasses = structClassId === "ALL_CLASSES";
    setSaving(true);
    try {
      const res = await fetch("/api/tenant/fees/structures", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isAllClasses
            ? {
                applyToAllClasses: true,
                feeHeadId: structHeadId,
                amountPkr: Number(structAmountPkr),
                frequency: structFreq,
              }
            : {
                classId: structClassId,
                feeHeadId: structHeadId,
                amountPkr: Number(structAmountPkr),
                frequency: structFreq,
              }
        ),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        updatedCount?: number;
      };
      if (!res.ok) {
        onNotify(json.error || `Failed to save fee structure (HTTP ${res.status}).`);
        return;
      }
      await onReload();
      onNotify(
        isAllClasses
          ? `Default fee structure applied to all ${json.updatedCount ?? data.classes.length} class(es).`
          : "Class fee structure saved."
      );
    } catch {
      onNotify("Network error while saving fee structure. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteStructure() {
    if (!deletingStructureId) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/tenant/fees/structures/${deletingStructureId}`,
        { method: "DELETE" }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to delete fee structure (HTTP ${res.status}).`);
        return;
      }
      setDeletingStructureId(null);
      await onReload();
      onNotify("Fee structure removed.");
    } catch {
      onNotify("Network error while deleting fee structure. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDiscount(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingDiscount) {
        const res = await fetch(
          `/api/tenant/fees/discounts/${editingDiscount.id}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              discountType: discType,
              value: Number(discValue),
              reason: discReason,
            }),
          }
        );
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to update discount (HTTP ${res.status}).`);
          return;
        }
        setEditingDiscount(null);
        await onReload();
        onNotify("Scholarship / discount updated.");
      } else {
        if (!discStudentId) return;
        const res = await fetch("/api/tenant/fees/discounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentId: discStudentId,
            discountType: discType,
            value: Number(discValue),
            reason: discReason,
          }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          onNotify(json.error || `Failed to assign scholarship/discount (HTTP ${res.status}).`);
          return;
        }
        await onReload();
        onNotify("Scholarship / discount saved for future challans.");
      }
    } catch {
      onNotify("Network error while saving scholarship/discount. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDiscount() {
    if (!deletingDiscountId) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/tenant/fees/discounts/${deletingDiscountId}`,
        { method: "DELETE" }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotify(json.error || `Failed to remove discount (HTTP ${res.status}).`);
        return;
      }
      setDeletingDiscountId(null);
      await onReload();
      onNotify("Scholarship / discount deleted.");
    } catch {
      onNotify("Network error while deleting discount. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Fee Management & Counter POS"
        subtitle="Integer-paisa challan billing, permission-gated scholarships, partial/full receipts & safe voiding"
      />
      <div className="overflow-x-auto -mx-1 px-1 pb-1 [scrollbar-width:thin]">
        <SegmentedButton
          value={subTab}
          onChange={setSubTab}
          options={[
            { value: "POS", label: "Fee Counter POS" },
            { value: "CHALLANS", label: "Generate Challans" },
            { value: "FAMILIES", label: "Families" },
            { value: "ACCOUNT", label: "Student account" },
            { value: "FINES", label: "Late fines" },
            { value: "STRUCTURES", label: "Structures & Discounts" },
            { value: "DEFAULTERS", label: `Defaulters (${defaulters.length})` },
          ]}
        />
      </div>

      {subTab === "FAMILIES" && <FamiliesPanel data={data} onReload={onReload} onNotify={onNotify} />}
      {subTab === "ACCOUNT" && <StudentAccountPanel data={data} onReload={onReload} onNotify={onNotify} />}
      {subTab === "FINES" && <LateFinesPanel data={data} onReload={onReload} onNotify={onNotify} />}

      {subTab === "POS" && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto max-w-full py-1.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(["OPEN", "PAID", "VOID", "ALL"] as const).map((st) => (
                <FilterChip
                  key={st}
                  label={st === "OPEN" ? "Unpaid & Partial" : st}
                  selected={statusFilter === st}
                  onClick={() => setStatusFilter(st)}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="h-9 px-3.5 rounded-full bg-md-surface-container-low border border-md-outline-variant/60 flex items-center gap-2 flex-1 sm:w-56 min-w-0">
                <Search className="w-4 h-4 text-md-on-surface-variant shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search challan #, student…"
                  className="w-full min-w-0 bg-transparent text-xs outline-none text-md-on-surface"
                />
              </div>
              <Button
                variant="tonal"
                size="sm"
                icon={<FileDown className="w-3.5 h-3.5" />}
                disabled={exportingPdf || visibleChallans.length === 0}
                onClick={() => void handleDownloadBatchChallansPdf()}
              >
                {exportingPdf ? "Building…" : "Batch Challans PDF"}
              </Button>
              <Button
                variant="outlined"
                size="sm"
                icon={<FileText className="w-3.5 h-3.5" />}
                disabled={visibleChallans.length === 0}
                onClick={handleDownloadChallanRegisterPdf}
              >
                Register PDF
              </Button>
            </div>
          </div>

          {visibleChallans.length === 0 ? (
            <EmptyState
              title="No fee challans found"
              subtitle="Set class fee amounts and generate monthly challans in the next tab."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm md-table">
                <thead>
                  <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Challan #</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Student</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Month / Due</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Net</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Paid</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Balance</th>
                    <th className="py-2.5 px-3 font-medium whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-md-divider/60">
                  {pagedChallans.map((c) => {
                    const stu = studentById.get(c.studentId);
                    return (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 font-mono text-xs font-medium whitespace-nowrap">
                          {c.challanNo}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-medium">
                            {stu ? formatStudentName(stu.firstName, stu.lastName) : "Student"}
                          </div>
                          <div className="text-xs text-md-on-surface-variant">
                            {stu?.className} · {stu?.admissionNo}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                          <div>{c.billingMonth}</div>
                          <div className="text-[11px] text-md-on-surface-variant">
                            Due {c.dueDate}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatPkr(c.netPayableMinor)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatPkr(c.paidMinor)}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                          {formatPkr(c.balanceMinor)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <StatusChip
                            label={c.status}
                            variant={mapStatusToChipVariant(c.status)}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {c.status !== "VOID" && (
                              <Button
                                variant="icon"
                                aria-label={`Download PDF for ${c.challanNo}`}
                                title="Download 3-copy Challan PDF"
                                className="w-8! h-8!"
                                disabled={exportingPdf}
                                onClick={() => void handleDownloadSingleChallanPdf(c)}
                              >
                                <FileDown className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            {canCollectPayments && c.balanceMinor > 0 && c.status !== "VOID" && (
                              <Button
                                variant="filled"
                                size="sm"
                                icon={<Banknote className="w-3.5 h-3.5" />}
                                onClick={() => {
                                  setPayChallan(c);
                                  setPayBankReceipt(null);
                                  setPayRef("");
                                  setPayIdempotencyKey(
                                    typeof crypto !== "undefined" && "randomUUID" in crypto
                                      ? `fee-${c.id}-${crypto.randomUUID()}`
                                      : `fee-${c.id}-${Date.now()}`
                                  );
                                  setPayAmountPkr(
                                    String(fromMinorUnits(c.balanceMinor))
                                  );
                                }}
                              >
                                Collect
                              </Button>
                            )}
                            {(() => {
                              const linkedPay = latestPaymentByChallanId.get(c.id);
                              if (!linkedPay) return null;
                              if (!linkedPay.hasBankReceipt && !canCollectPayments) return null;
                              return (
                                <Button
                                  variant="icon"
                                  aria-label={
                                    linkedPay.hasBankReceipt
                                      ? `View bank receipt for ${c.challanNo}`
                                      : `Attach bank receipt for ${c.challanNo}`
                                  }
                                  title={
                                    linkedPay.hasBankReceipt
                                      ? `View Bank Receipt (${linkedPay.bankReceiptName || linkedPay.receiptNo})`
                                      : "Attach Bank Receipt Slip"
                                  }
                                  className={`w-8! h-8! ${
                                    linkedPay.hasBankReceipt ? "text-md-primary!" : ""
                                  }`}
                                  onClick={() => setViewingReceiptPaymentId(linkedPay.id)}
                                >
                                  <Paperclip className="w-3.5 h-3.5" />
                                </Button>
                              );
                            })()}
                            {canManageChallans && c.status !== "VOID" && (
                              <Button
                                variant="icon"
                                aria-label="Edit due date"
                                title="Edit due date"
                                className="w-8! h-8!"
                                onClick={() => {
                                  setEditingChallan(c);
                                  setEditDueDate(c.dueDate);
                                }}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </Button>
                            )}
                            {canManageChallans && c.paidMinor === 0 && c.status !== "VOID" && (
                              <Button
                                variant="icon"
                                aria-label="Void challan"
                                title="Void challan"
                                className="w-8! h-8! hover:text-md-error!"
                                onClick={() => setVoidingChallan(c)}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {visibleChallans.length > 0 && (
            <PaginationBar
              page={challansPage}
              pageSize={challansPageSize}
              total={visibleChallans.length}
              onPageChange={setChallansPage}
              onPageSizeChange={(next) => {
                setChallansPageSize(next);
                setChallansPage(1);
              }}
              itemLabel="challans"
            />
          )}
        </Card>
      )}

      {subTab === "POS" && activePayments.length > 0 && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">Recent Collected Receipts</h3>
              <p className="text-xs text-md-on-surface-variant">
                Latest fee receipts with attached bank deposit slips &amp; IBFT proofs
              </p>
            </div>
            <StatusChip
              label={`${activePayments.filter((p) => p.hasBankReceipt).length} with bank receipt`}
              variant="primary"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm md-table">
              <thead>
                <tr className="border-b border-md-divider text-xs text-md-on-surface-variant">
                  <th className="py-2.5 px-3 whitespace-nowrap">Receipt #</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Student</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Challan #</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Mode &amp; Ref</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Bank Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-md-divider/60">
                {activePayments.slice(0, 15).map((p) => {
                  const stu = studentById.get(p.studentId);
                  const ch = challanById.get(p.challanId);
                  return (
                    <tr key={p.id}>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-md-primary">
                          {p.receiptNo}
                        </div>
                        <div className="font-mono text-[11px] text-md-on-surface-variant">
                          {String(p.collectedAt).slice(0, 10)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-medium whitespace-nowrap">
                        {stu ? formatStudentName(stu.firstName, stu.lastName) : "Student"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                        {p.challanNo || ch?.challanNo || "—"}
                      </td>
                      <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                        <span className="font-medium">
                          {p.paymentMode.replace(/_/g, " ")}
                        </span>
                        {p.referenceNo && (
                          <span className="font-mono text-[11px] text-md-on-surface-variant ml-1.5">
                            · {p.referenceNo}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs font-semibold text-right text-md-success whitespace-nowrap">
                        {formatPkr(p.amountMinor)}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            variant="icon"
                            size="sm"
                            aria-label={`Print 80mm receipt ${p.receiptNo}`}
                            title="Print 80mm Thermal Receipt"
                            onClick={() =>
                              printThermal80mmReceipt({
                                schoolName: schoolPdfInfo.name,
                                schoolAddress: schoolPdfInfo.address,
                                schoolPhone: schoolPdfInfo.phone,
                                receiptNo: p.receiptNo,
                                challanNo: p.challanNo || ch?.challanNo || "—",
                                studentName: stu
                                  ? formatStudentName(stu.firstName, stu.lastName)
                                  : "Student",
                                admissionNo: stu?.admissionNo,
                                classSection: stu
                                  ? [stu.className, stu.sectionName]
                                      .filter(Boolean)
                                      .join(" · ")
                                  : undefined,
                                paymentMode: p.paymentMode,
                                referenceNo: p.referenceNo || undefined,
                                amountMinor: p.amountMinor,
                                collectedAt: String(p.collectedAt),
                                collectedBy: p.collectedByName || undefined,
                              })
                            }
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </Button>
                          {p.hasBankReceipt ? (
                            <Button
                              variant="tonal"
                              size="sm"
                              icon={<Paperclip className="w-3.5 h-3.5" />}
                              onClick={() => setViewingReceiptPaymentId(p.id)}
                            >
                              View Slip
                            </Button>
                          ) : canCollectPayments ? (
                            <Button
                              variant="outlined"
                              size="sm"
                              icon={<Paperclip className="w-3.5 h-3.5" />}
                              onClick={() => setViewingReceiptPaymentId(p.id)}
                            >
                              Attach Slip
                            </Button>
                          ) : (
                            <span className="text-xs text-md-on-surface-variant">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {subTab === "CHALLANS" && (
        <Card className="space-y-4">
          <div className="flex items-start gap-2.5">
            <Receipt className="w-5 h-5 text-md-primary shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold">
                Batch Monthly Challan Generator
              </h3>
              <p className="text-xs text-md-on-surface-variant">
                Server recomputes gross tuition, scholarships, and posts balanced Receivable/Revenue journals automatically.
              </p>
            </div>
          </div>

          {!canManageChallans ? (
            <p className="text-sm text-md-on-surface-variant">
              Your role can view challans but not generate them. Ask the accountant, principal or school owner.
            </p>
          ) : (
          <form onSubmit={handleGenerateChallans} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <OutlinedTextField
                label="Billing Month (YYYY-MM)"
                mono
                required
                value={billingMonth}
                onChange={setBillingMonth}
              />
              <OutlinedTextField
                label="Due Date"
                type="date"
                required
                value={dueDate}
                onChange={setDueDate}
              />
              <OutlinedTextField
                label="Target Class"
                value={genClassId}
                onChange={setGenClassId}
                options={[
                  { value: "ALL", label: "All Active Classes" },
                  ...data.classes.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="submit"
                variant="filled"
                disabled={saving}
                icon={<Plus className="w-4 h-4" />}
              >
                {saving ? "Generating…" : "Generate & Post Challans"}
              </Button>
              <Button
                type="button"
                variant="tonal"
                disabled={exportingPdf}
                icon={<FileDown className="w-4 h-4" />}
                onClick={() =>
                  void handleDownloadBatchChallansPdf({
                    billingMonth,
                    classId: genClassId,
                    status: "OPEN",
                  })
                }
              >
                {exportingPdf ? "Building PDF…" : `Download ${billingMonth} Challans PDF`}
              </Button>
            </div>
          </form>
          )}
        </Card>
      )}

      {subTab === "STRUCTURES" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold">Class Fee Structures</h3>
              <p className="text-xs text-md-on-surface-variant">
                Set default Tuition Fee, Security Fee, AC Charges, Admission Fee, Registration Fee, and Annual Dues. These defaults appear on the online admission form and pre-fill editable charges during in-app admission.
              </p>
            </div>
            {canManageStructures && (
            <form onSubmit={handleSaveStructure} className="space-y-3">
              <OutlinedTextField
                label="Class"
                value={structClassId}
                onChange={setStructClassId}
                options={[
                  { value: "ALL_CLASSES", label: "All Classes (Apply as default to every class)" },
                  ...data.classes.map((c) => ({
                    value: c.id,
                    label: c.name,
                  })),
                ]}
              />
              <OutlinedTextField
                label="Fee Head"
                value={structHeadId}
                onChange={(nextHeadId) => {
                  setStructHeadId(nextHeadId);
                  const head = headById.get(nextHeadId);
                  if (head) {
                    if (head.code === "TUITION" || head.code === "AC_CHARGES") {
                      setStructFreq("MONTHLY");
                    } else if (head.code === "ANNUAL_DUES") {
                      setStructFreq("ANNUAL");
                    } else if (
                      head.code === "ADMISSION" ||
                      head.code === "REGISTRATION" ||
                      head.code === "SECURITY"
                    ) {
                      setStructFreq("ONE_TIME");
                    }
                  }
                }}
                options={data.fees.feeHeads.map((h) => ({
                  value: h.id,
                  label: `${h.code} · ${h.name}`,
                }))}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <OutlinedTextField
                  label="Amount (PKR)"
                  type="number"
                  mono
                  value={structAmountPkr}
                  onChange={setStructAmountPkr}
                />
                <OutlinedTextField
                  label="Frequency"
                  value={structFreq}
                  onChange={(v) =>
                    setStructFreq(v as "MONTHLY" | "ANNUAL" | "ONE_TIME")
                  }
                  options={[
                    { value: "MONTHLY", label: "Monthly" },
                    { value: "ANNUAL", label: "Annual" },
                    { value: "ONE_TIME", label: "One-Time" },
                  ]}
                />
              </div>
              <Button type="submit" variant="filled" disabled={saving}>
                Save Fee Structure
              </Button>
            </form>
            )}

            {data.fees.structures.length > 0 && (
              <div className="border-t border-md-divider pt-3 space-y-2">
                <div className="text-xs font-semibold text-md-on-surface-variant">
                  Saved Fee Rules ({data.fees.structures.length})
                </div>
                <div className="space-y-1.5">
                  {data.fees.structures.map((st) => (
                    <div
                      key={st.id}
                      className="px-3 py-2 rounded-xl bg-md-surface-container-low flex items-center justify-between text-xs"
                    >
                      <span>
                        <strong>
                          {classById.get(st.classId)?.name || "Class"}
                        </strong>{" "}
                        · {headById.get(st.feeHeadId)?.name || "Fee"} (
                        {st.frequency})
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold">
                          {formatPkr(st.amountMinor)}
                        </span>
                        {canManageStructures && (
                          <>
                            <button
                              type="button"
                              aria-label="Edit structure"
                              onClick={() => {
                                setStructClassId(st.classId);
                                setStructHeadId(st.feeHeadId);
                                setStructAmountPkr(String(fromMinorUnits(st.amountMinor)));
                                setStructFreq(st.frequency);
                              }}
                              className="p-1 rounded-lg hover:bg-md-secondary-container text-md-on-surface-variant hover:text-md-on-surface"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete structure"
                              onClick={() => setDeletingStructureId(st.id)}
                              className="p-1 rounded-lg hover:bg-md-error-container text-md-on-surface-variant hover:text-md-error"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {editingDiscount
                  ? "Edit Scholarship / Discount"
                  : "Scholarships & Fee Discounts"}
              </h3>
              <Percent className="w-4 h-4 text-md-primary shrink-0" />
            </div>
            {!canManageDiscounts ? (
              <div className="text-xs text-md-on-surface-variant p-4 rounded-xl bg-md-surface-container-low">
                Permission-gated: Only Owner or Principal can approve student scholarships and fee discounts.
              </div>
            ) : (
              <form onSubmit={handleSaveDiscount} className="space-y-3">
                {!editingDiscount && (
                  <OutlinedTextField
                    label="Student"
                    value={discStudentId}
                    onChange={setDiscStudentId}
                    options={data.students.map((s) => ({
                      value: s.id,
                      label: `${s.admissionNo} · ${formatStudentName(s.firstName, s.lastName)}`,
                    }))}
                  />
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <OutlinedTextField
                    label="Discount Type"
                    value={discType}
                    onChange={(v) =>
                      setDiscType(v as "PERCENT" | "FIXED_PKR")
                    }
                    options={[
                      { value: "PERCENT", label: "Percentage (%)" },
                      { value: "FIXED_PKR", label: "Fixed PKR" },
                    ]}
                  />
                  <OutlinedTextField
                    label={discType === "PERCENT" ? "Percent (0-100)" : "PKR"}
                    type="number"
                    mono
                    value={discValue}
                    onChange={setDiscValue}
                  />
                </div>
                <OutlinedTextField
                  label="Approval Reason"
                  value={discReason}
                  onChange={setDiscReason}
                />
                <div className="flex flex-wrap gap-2">
                  {editingDiscount && (
                    <Button
                      variant="text"
                      onClick={() => setEditingDiscount(null)}
                    >
                      Cancel Edit
                    </Button>
                  )}
                  <Button type="submit" variant="tonal" disabled={saving}>
                    {editingDiscount
                      ? "Update Scholarship"
                      : "Approve Scholarship / Discount"}
                  </Button>
                </div>
              </form>
            )}

            {data.fees.discounts.length > 0 && (
              <div className="border-t border-md-divider pt-3 space-y-2">
                <div className="text-xs font-semibold text-md-on-surface-variant">
                  Active Student Scholarships ({data.fees.discounts.length})
                </div>
                <div className="space-y-1.5">
                  {data.fees.discounts.map((d) => {
                    const stu = studentById.get(d.studentId);
                    return (
                      <div
                        key={d.id}
                        className="px-3 py-2 rounded-xl bg-md-surface-container-low flex items-center justify-between text-xs gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium truncate">
                            {stu
                              ? `${formatStudentName(stu.firstName, stu.lastName)} (${stu.admissionNo})`
                              : "Student"}
                          </div>
                          <div className="text-md-on-surface-variant truncate">
                            {d.reason}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <StatusChip
                            label={
                              d.discountType === "PERCENT"
                                ? `${d.value}%`
                                : formatPkr(d.value)
                            }
                            variant="success"
                          />
                          {canManageDiscounts && (
                            <>
                              <button
                                type="button"
                                aria-label="Edit discount"
                                onClick={() => {
                                  setEditingDiscount(d);
                                  setDiscType(
                                    d.discountType === "PERCENT"
                                      ? "PERCENT"
                                      : "FIXED_PKR"
                                  );
                                  setDiscValue(
                                    d.discountType === "PERCENT"
                                      ? String(d.value)
                                      : String(fromMinorUnits(d.value))
                                  );
                                  setDiscReason(d.reason);
                                }}
                                className="p-1 rounded-lg hover:bg-md-secondary-container"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete discount"
                                onClick={() => setDeletingDiscountId(d.id)}
                                className="p-1 rounded-lg hover:bg-md-error-container hover:text-md-error"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {subTab === "DEFAULTERS" && (
        <DefaultersPanel
          data={data}
          canCollectPayments={canCollectPayments}
          reloadNonce={defaultersReloadNonce}
          onCollectChallan={(defChallan) => {
            setPayChallan({
              id: defChallan.id,
              challanNo: defChallan.challanNo,
              studentId: defChallan.studentId,
              studentName: defChallan.studentName,
              admissionNo: defChallan.admissionNo,
              classSection: [defChallan.className, defChallan.sectionName]
                .filter(Boolean)
                .join(" · "),
              balanceMinor: defChallan.balanceMinor,
            });
            setPayBankReceipt(null);
            setPayRef("");
            setPayIdempotencyKey(
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? `fee-${defChallan.id}-${crypto.randomUUID()}`
                : `fee-${defChallan.id}-${Date.now()}`
            );
            setPayAmountPkr(String(fromMinorUnits(defChallan.balanceMinor)));
          }}
          onNotify={onNotify}
        />
      )}

      {/* Collect Payment Modal */}
      {payChallan && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-md max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">
                Collect Fee ({payChallan.challanNo})
              </h3>
              <Button
                variant="icon"
                aria-label="Close"
                onClick={() => {
                  setPayChallan(null);
                  setPayBankReceipt(null);
                }}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div className="p-3 rounded-xl bg-md-surface-container-low text-xs flex justify-between">
              <span>Remaining Balance</span>
              <strong className="font-mono">
                {formatPkr(payChallan.balanceMinor)}
              </strong>
            </div>
            <form onSubmit={handleCollectPayment} className="space-y-4">
              <OutlinedTextField
                label="Amount Received (PKR)"
                type="number"
                mono
                required
                value={payAmountPkr}
                onChange={setPayAmountPkr}
                helperText="Supports partial or full payment"
              />
              <OutlinedTextField
                label="Payment Mode"
                value={payMode}
                onChange={(v) => setPayMode(v as typeof payMode)}
                options={[
                  { value: "CASH", label: "Cash Counter" },
                  { value: "IBFT", label: "IBFT / Online Bank" },
                  { value: "BANK_TRANSFER", label: "Bank Counter Deposit" },
                  { value: "CHEQUE", label: "Cheque / Pay Order" },
                  { value: "CARD", label: "Debit / Credit Card" },
                  { value: "MOBILE_WALLET", label: "JazzCash / Easypaisa" },
                ]}
              />
              <OutlinedTextField
                label="Reference / Slip # (optional)"
                mono
                value={payRef}
                onChange={setPayRef}
              />
              <BankReceiptField
                value={payBankReceipt}
                onChange={setPayBankReceipt}
                recommended={payMode !== "CASH"}
                compact
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="text"
                  onClick={() => {
                    setPayChallan(null);
                    setPayBankReceipt(null);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  {saving ? "Posting…" : "Post Receipt"}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Edit Challan Due Date Modal */}
      {editingChallan && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-sm max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                Edit Challan ({editingChallan.challanNo})
              </h3>
              <Button variant="icon" aria-label="Close" onClick={() => setEditingChallan(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <form onSubmit={handleUpdateChallan} className="space-y-4">
              <OutlinedTextField
                label="Due Date"
                type="date"
                required
                value={editDueDate}
                onChange={setEditDueDate}
              />
              <div className="flex justify-end gap-2">
                <Button variant="text" onClick={() => setEditingChallan(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="filled" disabled={saving}>
                  Save Due Date
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Printable 80mm Receipt Modal */}
      {receiptModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-[60] bg-(--md-scrim) backdrop-blur-[2px] flex items-center justify-center p-4 md-anim-fade">
          <Card className="w-full max-w-sm max-h-[90vh] overflow-y-auto space-y-4 rounded-[28px] sm:rounded-[32px] shadow-(--md-elevation-3) md-anim-dialog">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Fee Receipt</h3>
              <Button variant="icon" aria-label="Close" onClick={() => setReceiptModal(null)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div
              id="printable-receipt"
              className="p-3.5 rounded-xl border border-md-outline-variant bg-md-surface-container-lowest font-mono text-xs space-y-2"
            >
              <div className="text-center font-bold text-sm break-words">
                {schoolPdfInfo.name}
              </div>
              <div className="text-center text-[11px] opacity-80">
                OFFICIAL FEE RECEIPT
              </div>
              <div className="border-t border-dashed border-md-outline-variant pt-2 space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="shrink-0">Receipt #:</span>
                  <strong className="text-right break-words min-w-0">
                    {receiptModal.receiptNo}
                  </strong>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="shrink-0">Challan #:</span>
                  <span className="text-right break-words min-w-0">
                    {receiptModal.challanNo}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="shrink-0">Student:</span>
                  <span className="text-right break-words min-w-0">
                    {receiptModal.studentName}
                  </span>
                </div>
                {receiptModal.classSection && (
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Class:</span>
                    <span className="text-right break-words min-w-0">
                      {receiptModal.classSection}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span className="shrink-0">Mode:</span>
                  <span className="text-right break-words min-w-0">
                    {receiptModal.paymentMode.replace(/_/g, " ")}
                  </span>
                </div>
                {receiptModal.referenceNo && (
                  <div className="flex justify-between gap-2">
                    <span className="shrink-0">Ref / Slip:</span>
                    <span className="text-right break-words min-w-0">
                      {receiptModal.referenceNo}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 text-sm font-bold pt-1 border-t border-dashed border-md-outline-variant">
                  <span className="shrink-0">PAID:</span>
                  <span className="text-right break-words min-w-0">
                    {formatPkr(receiptModal.amountMinor)}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="text" onClick={() => setReceiptModal(null)}>
                Close
              </Button>
              {receiptModal.paymentId && receiptModal.hasBankReceipt && (
                <Button
                  variant="outlined"
                  icon={<Paperclip className="w-4 h-4" />}
                  onClick={() => {
                    const pid = receiptModal.paymentId!;
                    setReceiptModal(null);
                    setViewingReceiptPaymentId(pid);
                  }}
                >
                  View Bank Slip
                </Button>
              )}
              <Button
                variant="tonal"
                icon={<FileDown className="w-4 h-4" />}
                onClick={async () => {
                  const ok = await withPdfModule(
                    (pdf) =>
                      pdf.downloadFeeReceiptPdf(schoolPdfInfo, {
                        receiptNo: receiptModal.receiptNo,
                        challanNo: receiptModal.challanNo,
                        studentName: receiptModal.studentName,
                        admissionNo: receiptModal.admissionNo,
                        className: receiptModal.classSection,
                        amountMinor: receiptModal.amountMinor,
                        paymentMode: receiptModal.paymentMode,
                        referenceNo: receiptModal.referenceNo,
                        collectedAt: receiptModal.collectedAt,
                        collectedBy: data.actor.fullName,
                      }),
                    onNotify
                  );
                  if (ok) onNotify(`Downloaded receipt PDF (${receiptModal.receiptNo}).`);
                }}
              >
                Download PDF
              </Button>
              <Button
                variant="filled"
                icon={<Printer className="w-4 h-4" />}
                onClick={() =>
                  printThermal80mmReceipt({
                    schoolName: schoolPdfInfo.name,
                    schoolAddress: schoolPdfInfo.address,
                    schoolPhone: schoolPdfInfo.phone,
                    receiptNo: receiptModal.receiptNo,
                    challanNo: receiptModal.challanNo,
                    studentName: receiptModal.studentName,
                    admissionNo: receiptModal.admissionNo,
                    classSection: receiptModal.classSection,
                    paymentMode: receiptModal.paymentMode,
                    referenceNo: receiptModal.referenceNo,
                    amountMinor: receiptModal.amountMinor,
                    collectedAt: receiptModal.collectedAt,
                    collectedBy: data.actor.fullName,
                  })
                }
              >
                Print 80mm Receipt
              </Button>
            </div>
          </Card>
        </div>
      )}

      {viewingReceiptPaymentId && (
        <BankReceiptViewerModal
          paymentId={viewingReceiptPaymentId}
          canAttach={canCollectPayments}
          onClose={() => setViewingReceiptPaymentId(null)}
          onUpdated={onReload}
          onNotify={onNotify}
        />
      )}

      <ConfirmDialog
        open={Boolean(voidingChallan)}
        danger
        busy={saving}
        title={`Void Challan "${voidingChallan?.challanNo}"?`}
        description="Marks this unpaid challan as VOID and automatically posts a balanced double-entry reversal voucher to clear Student Fee Receivable."
        confirmLabel="Void Challan"
        onCancel={() => setVoidingChallan(null)}
        onConfirm={handleVoidChallan}
      />

      <ConfirmDialog
        open={Boolean(deletingStructureId)}
        danger
        busy={saving}
        title="Delete Fee Structure Rule?"
        description="Removes this class fee rule from future challan generations. Existing issued challans are unaffected."
        confirmLabel="Delete Rule"
        onCancel={() => setDeletingStructureId(null)}
        onConfirm={handleDeleteStructure}
      />

      <ConfirmDialog
        open={Boolean(deletingDiscountId)}
        danger
        busy={saving}
        title="Remove Student Scholarship / Discount?"
        description="Stops applying this discount on future monthly challans."
        confirmLabel="Remove Discount"
        onCancel={() => setDeletingDiscountId(null)}
        onConfirm={handleDeleteDiscount}
      />
    </div>
  );
}
