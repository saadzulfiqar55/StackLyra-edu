import { sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import type { DocumentType } from "@/db/schema/tenant";

/**
 * Atomic per-tenant sequential document numbering (`ADM-2026-0001`, `CHL-2026-0001`, etc.).
 */
export async function nextDocumentNumber(
  tx: DbTransaction,
  tenantId: string,
  docType: DocumentType,
  prefix: string,
  fiscalYear = new Date().getFullYear()
): Promise<string> {
  const result = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (${tenantId}, ${docType}, ${prefix}, ${fiscalYear}, 1)
    ON CONFLICT (tenant_id, doc_type, fiscal_year)
    DO UPDATE SET last_number = document_sequences.last_number + 1
    RETURNING last_number
  `);

  const nextNum = Number(result.rows[0]?.last_number ?? 1);
  return `${prefix}-${fiscalYear}-${String(nextNum).padStart(4, "0")}`;
}

/** Next family code, e.g. FAM-0042: one running number per school (siblings share a family). */
export async function nextFamilyCode(tx: DbTransaction, tenantId: string): Promise<string> {
  const res = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (${tenantId}, 'FAM', 'FAM', 0, 1)
    ON CONFLICT (tenant_id, doc_type, fiscal_year)
    DO UPDATE SET last_number = document_sequences.last_number + 1
    RETURNING last_number
  `);
  return `FAM-${String(Number(res.rows[0]?.last_number ?? 1)).padStart(4, "0")}`;
}
