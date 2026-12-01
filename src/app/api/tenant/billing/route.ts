import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import {
  billingInvoices,
  plans,
  platformAuditLogs,
  subscriptions,
} from "@/db/schema/platform";
import { requireTenantSession } from "@/core/auth/session";
import { getBillingProvider } from "@/core/billing";
import { DomainError, toApiErrorResponse } from "@/core/db/http-errors";
import { withTenantDb } from "@/core/db/tenant-db";

const CreateProformaSchema = z.object({
  action: z.literal("CREATE_PROFORMA"),
  planCode: z.enum(["STARTER", "GROWTH", "ENTERPRISE"]),
  billingCycle: z.enum(["MONTHLY", "ANNUAL"]).default("MONTHLY"),
  provider: z.enum(["MANUAL_IBFT", "STRIPE", "PADDLE"]).default("MANUAL_IBFT"),
});

const SubmitIbftSchema = z.object({
  action: z.literal("SUBMIT_IBFT"),
  invoiceId: z.string().uuid(),
  ibftReferenceNo: z.string().min(4).max(80),
  ibftBankName: z.string().min(2).max(80),
  ibftReceiptUrl: z
    .string()
    .trim()
    .max(300)
    .url("Receipt link must be a valid URL.")
    .refine((u) => u.startsWith("https://"), "Receipt link must start with https://.")
    .optional()
    .or(z.literal("")),
});

export async function GET() {
  try {
    const actor = await requireTenantSession("billing:manage");
    const data = await withTenantDb(
      actor.tenantId,
      async (tx) => {
        const [sub] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.tenantId, actor.tenantId))
          .limit(1);

        const allPlans = await tx.select().from(plans).where(eq(plans.isActive, true));
        const invoices = await tx
          .select()
          .from(billingInvoices)
          .where(eq(billingInvoices.tenantId, actor.tenantId))
          .orderBy(desc(billingInvoices.createdAt));

        return { subscription: sub || null, plans: allPlans, invoices };
      },
      { mode: "read", actorUserId: actor.id }
    );

    return NextResponse.json({
      ...data,
      ibftAccount: {
        bankName: process.env.IBFT_BANK_NAME?.trim() || "Meezan Bank",
        accountTitle:
          process.env.IBFT_ACCOUNT_TITLE?.trim() || "StackLyra Technologies",
        iban:
          process.env.IBFT_IBAN?.trim() || "PK00MEZN0000000000000000",
      },
    });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await requireTenantSession("billing:manage");
    const body = await req.json();
    const db = getDb();

    if (body?.action === "SUBMIT_IBFT") {
      const parsed = SubmitIbftSchema.parse(body);

      const updated = await db.transaction(async (tx) => {
        // Row lock: concurrent submit/review of the same invoice is serialised.
        const [inv] = await tx
          .select()
          .from(billingInvoices)
          .where(
            and(
              eq(billingInvoices.id, parsed.invoiceId),
              eq(billingInvoices.tenantId, actor.tenantId)
            )
          )
          .limit(1)
          .for("update");

        if (!inv) {
          throw new DomainError("INVOICE_NOT_FOUND", 404, "Proforma invoice not found.");
        }
        if (inv.provider !== "MANUAL_IBFT") {
          throw new DomainError(
            "INVOICE_NOT_IBFT",
            409,
            `Invoice ${inv.invoiceNo} is not a bank-transfer invoice.`
          );
        }
        // Allowed: first submission, or resubmission after the platform rejected it.
        if (inv.status !== "PROFORMA_PENDING" && inv.status !== "FAILED") {
          throw new DomainError(
            "INVOICE_STATE_CONFLICT",
            409,
            inv.status === "PAID"
              ? `Invoice ${inv.invoiceNo} is already paid.`
              : inv.status === "SUBMITTED_FOR_REVIEW"
              ? `A transfer slip for ${inv.invoiceNo} is already under review.`
              : `Invoice ${inv.invoiceNo} can no longer accept a transfer slip (${inv.status}).`
          );
        }

        const [row] = await tx
          .update(billingInvoices)
          .set({
            status: "SUBMITTED_FOR_REVIEW",
            ibftReferenceNo: parsed.ibftReferenceNo.trim(),
            ibftBankName: parsed.ibftBankName.trim(),
            ibftReceiptUrl: parsed.ibftReceiptUrl?.trim() || null,
            ibftSubmittedAt: new Date(),
            reviewNotes: null,
            updatedAt: new Date(),
          })
          .where(eq(billingInvoices.id, inv.id))
          .returning();

        await tx.insert(platformAuditLogs).values({
          targetTenantId: actor.tenantId,
          action: "IBFT_SLIP_SUBMITTED",
          entityType: "BillingInvoice",
          entityId: inv.id,
          metadata: {
            invoiceNo: inv.invoiceNo,
            previousStatus: inv.status,
            ibftReferenceNo: parsed.ibftReferenceNo,
            ibftBankName: parsed.ibftBankName,
            submittedByUserId: actor.id,
          },
        });

        return row;
      });

      return NextResponse.json({ invoice: updated });
    }

    const parsed = CreateProformaSchema.parse(body);
    if (parsed.provider !== "MANUAL_IBFT") {
      // Stripe/Paddle adapters are stubs (no real checkout); refuse until integrated.
      throw new DomainError(
        "PROVIDER_UNAVAILABLE",
        400,
        "Card payments are not available yet. Please pay by bank transfer (IBFT)."
      );
    }

    const result = await db.transaction(async (tx) => {
      const [plan] = await tx
        .select()
        .from(plans)
        .where(and(eq(plans.code, parsed.planCode), eq(plans.isActive, true)))
        .limit(1);
      if (!plan) {
        throw new DomainError("PLAN_NOT_FOUND", 404, "Plan not found.");
      }

      // Lock the subscription row so two proforma requests can't race each other.
      const [sub] = await tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, actor.tenantId))
        .limit(1)
        .for("update");
      if (!sub) {
        throw new DomainError("SUBSCRIPTION_NOT_FOUND", 404, "Subscription record missing.");
      }

      const open = await tx
        .select()
        .from(billingInvoices)
        .where(
          and(
            eq(billingInvoices.tenantId, actor.tenantId),
            inArray(billingInvoices.status, ["PROFORMA_PENDING", "SUBMITTED_FOR_REVIEW"])
          )
        );

      const underReview = open.find((i) => i.status === "SUBMITTED_FOR_REVIEW");
      if (underReview) {
        throw new DomainError(
          "INVOICE_UNDER_REVIEW",
          409,
          `Invoice ${underReview.invoiceNo} is awaiting payment verification. Wait for it to be approved or rejected before creating another.`
        );
      }

      const amountMinor =
        parsed.billingCycle === "ANNUAL" ? plan.annualPriceMinor : plan.monthlyPriceMinor;

      // Reuse an identical open proforma instead of piling up duplicates.
      const sameOpen = open.find(
        (i) =>
          i.status === "PROFORMA_PENDING" &&
          i.planId === plan.id &&
          i.billingCycle === parsed.billingCycle &&
          i.amountMinor === amountMinor
      );
      if (sameOpen) return { invoice: sameOpen, plan, reused: true };

      // Any other unpaid proforma is superseded by the new one.
      if (open.length > 0) {
        await tx
          .update(billingInvoices)
          .set({ status: "VOID", reviewNotes: "Superseded by a newer proforma.", updatedAt: new Date() })
          .where(
            and(
              eq(billingInvoices.tenantId, actor.tenantId),
              eq(billingInvoices.status, "PROFORMA_PENDING")
            )
          );
      }

      const seq = await tx.execute<{ n: string }>(sql`SELECT nextval('billing_invoice_no_seq') AS n`);
      const invoiceNo = `INV-${new Date().getUTCFullYear()}-${String(seq.rows[0].n).padStart(6, "0")}`;
      const dueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      const [invoice] = await tx
        .insert(billingInvoices)
        .values({
          tenantId: actor.tenantId,
          subscriptionId: sub.id,
          planId: plan.id,
          billingCycle: parsed.billingCycle,
          invoiceNo,
          provider: "MANUAL_IBFT",
          amountMinor,
          currency: plan.currency,
          status: "PROFORMA_PENDING",
          dueDate,
        })
        .returning();

      return { invoice, plan, reused: false };
    });

    const checkout = await getBillingProvider("MANUAL_IBFT").createCheckoutOrProforma({
      tenantId: actor.tenantId,
      tenantSlug: actor.tenantSlug,
      planId: result.plan.id,
      planCode: result.plan.code,
      billingCycle: parsed.billingCycle,
      amountMinor: result.invoice.amountMinor,
      currency: result.plan.currency,
    });

    return NextResponse.json(
      { invoice: result.invoice, checkout, reused: result.reused },
      { status: result.reused ? 200 : 201 }
    );
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
