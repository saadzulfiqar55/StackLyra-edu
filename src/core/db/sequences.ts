import { sql } from "drizzle-orm";
import type { DbTransaction } from "@/db";
import type { DocumentType } from "@/db/schema/tenant";
import { schoolTodayIso } from "@/core/time";

function defaultSchoolYear(): number {
  return Number(schoolTodayIso().slice(0, 4));
}

/**
 * Atomic per-tenant sequential document numbering (`ADM-2026-0001`, `CHL-2026-0001`, etc.).
 */
export async function nextDocumentNumber(
  tx: DbTransaction,
  tenantId: string,
  docType: DocumentType,
  prefix: string,
  fiscalYear = defaultSchoolYear()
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

/**
 * Batch-allocates `count` sequential document numbers in ONE atomic UPDATE,
 * eliminating N sequential sequence locks during bulk student import or challan generation.
 */
export async function nextDocumentNumbers(
  tx: DbTransaction,
  tenantId: string,
  docType: DocumentType,
  prefix: string,
  count: number,
  fiscalYear = defaultSchoolYear()
): Promise<string[]> {
  if (count <= 0) return [];
  const result = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (${tenantId}, ${docType}, ${prefix}, ${fiscalYear}, ${count})
    ON CONFLICT (tenant_id, doc_type, fiscal_year)
    DO UPDATE SET last_number = document_sequences.last_number + ${count}
    RETURNING last_number
  `);
  const endNum = Number(result.rows[0]?.last_number ?? count);
  const startNum = endNum - count + 1;
  const out: string[] = [];
  for (let n = startNum; n <= endNum; n++) {
    out.push(`${prefix}-${fiscalYear}-${String(n).padStart(4, "0")}`);
  }
  return out;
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

/** Batch-allocates `count` atomic family codes (`FAM-0001`, ...). */
export async function nextFamilyCodes(
  tx: DbTransaction,
  tenantId: string,
  count: number
): Promise<string[]> {
  if (count <= 0) return [];
  const res = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (${tenantId}, 'FAM', 'FAM', 0, ${count})
    ON CONFLICT (tenant_id, doc_type, fiscal_year)
    DO UPDATE SET last_number = document_sequences.last_number + ${count}
    RETURNING last_number
  `);
  const endNum = Number(res.rows[0]?.last_number ?? count);
  const startNum = endNum - count + 1;
  const out: string[] = [];
  for (let n = startNum; n <= endNum; n++) {
    out.push(`FAM-${String(n).padStart(4, "0")}`);
  }
  return out;
}

/**
 * Atomic employee code generator (`EMP-001`, `EMP-002`, ...) seeded from existing
 * `staff_members` rows if the sequence has not been initialized yet.
 */
export async function nextEmployeeCodes(
  tx: DbTransaction,
  tenantId: string,
  count = 1
): Promise<string[]> {
  if (count <= 0) return [];
  const res = await tx.execute<{ last_number: number }>(sql`
    INSERT INTO document_sequences (tenant_id, doc_type, prefix, fiscal_year, last_number)
    VALUES (
      ${tenantId},
      'EMP',
      'EMP',
      0,
      COALESCE(
        (
          SELECT MAX(substring(employee_code FROM '^EMP-([0-9]+)$')::int)
          FROM staff_members
          WHERE tenant_id = ${tenantId}
        ),
        0
      ) + ${count}
    )
    ON CONFLICT (tenant_id, doc_type, fiscal_year)
    DO UPDATE SET last_number = document_sequences.last_number + ${count}
    RETURNING last_number
  `);
  const endNum = Number(res.rows[0]?.last_number ?? count);
  const startNum = endNum - count + 1;
  const out: string[] = [];
  for (let n = startNum; n <= endNum; n++) {
    out.push(`EMP-${String(n).padStart(3, "0")}`);
  }
  return out;
}
