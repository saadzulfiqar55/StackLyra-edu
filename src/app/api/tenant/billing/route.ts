import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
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
  ibftReceiptUrl: z.string().max(300).optional(),
});

export async function GET() {
  try {
    const actor = await requireTenantSession("billing:manage");
    const db = getDb();

    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, actor.tenantId))
      .limit(1);

    const allPlans = await db.select().from(plans);
    const invoices = await db
      .select()
      .from(billingInvoices)
      .where(eq(billingInvoices.tenantId, actor.tenantId))
      .orderBy(desc(billingInvoices.createdAt));

    return NextResponse.json({
      subscription: sub || null,
      plans: allPlans,
      invoices,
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
      const [inv] = await db
        .select()
        .from(billingInvoices)
        .where(
          and(
            eq(billingInvoices.id, parsed.invoiceId),
            eq(billingInvoices.tenantId, actor.tenantId)
          )
        )
        .limit(1);

      if (!inv) {
        throw new DomainError(
          "INVOICE_NOT_FOUND",
          404,
          "Proforma invoice not found."
        );
      }

      const [updated] = await db
        .update(billingInvoices)
        .set({
          status: "SUBMITTED_FOR_REVIEW",
          ibftReferenceNo: parsed.ibftReferenceNo.trim(),
          ibftBankName: parsed.ibftBankName.trim(),
          ibftReceiptUrl: parsed.ibftReceiptUrl?.trim() || null,
          ibftSubmittedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(billingInvoices.id, inv.id))
        .returning();

      await db.insert(platformAuditLogs).values({
        targetTenantId: actor.tenantId,
        action: "IBFT_SLIP_SUBMITTED",
        entityType: "BillingInvoice",
        entityId: inv.id,
        metadata: {
          invoiceNo: inv.invoiceNo,
          ibftReferenceNo: parsed.ibftReferenceNo,
          ibftBankName: parsed.ibftBankName,
        },
      });

      return NextResponse.json({ invoice: updated });
    }

    const parsed = CreateProformaSchema.parse(body);

    const [plan] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, parsed.planCode))
      .limit(1);
    if (!plan) {
      throw new DomainError("PLAN_NOT_FOUND", 404, "Plan not found.");
    }

    const [sub] = await db
      .select()
      .from(subscriptions)
      .where(eq(subscriptions.tenantId, actor.tenantId))
      .limit(1);
    if (!sub) {
      throw new DomainError(
        "SUBSCRIPTION_NOT_FOUND",
        404,
        "Subscription record missing."
      );
    }

    const amountMinor =
      parsed.billingCycle === "ANNUAL"
        ? plan.annualPriceMinor
        : plan.monthlyPriceMinor;

    const providerAdapter = getBillingProvider(parsed.provider);
    const checkout = await providerAdapter.createCheckoutOrProforma({
      tenantId: actor.tenantId,
      tenantSlug: actor.tenantSlug,
      planId: plan.id,
      planCode: plan.code,
      billingCycle: parsed.billingCycle,
      amountMinor,
      currency: plan.currency,
    });

    const invoiceNo = `INV-${new Date().getFullYear()}-${Math.floor(
      100000 + Math.random() * 899999
    )}`;
    const dueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const [invoice] = await db
      .insert(billingInvoices)
      .values({
        tenantId: actor.tenantId,
        subscriptionId: sub.id,
        planId: plan.id,
        billingCycle: parsed.billingCycle,
        invoiceNo,
        provider: parsed.provider,
        amountMinor,
        currency: plan.currency,
        status: "PROFORMA_PENDING",
        dueDate,
      })
      .returning();

    return NextResponse.json({ invoice, checkout }, { status: 201 });
  } catch (err) {
    return toApiErrorResponse(err);
  }
}
