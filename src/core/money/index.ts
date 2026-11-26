export interface DoubleEntryInputLine {
  accountId: string;
  debitMinor: number;
  creditMinor: number;
  memo?: string;
}

/**
 * Integer Minor-Unit (Paisa) Financial Math Engine
 * Prevents IEEE 754 floating-point drift (1 PKR = 100 paisa).
 */
export function toMinorUnits(pkrAmount: number): number {
  if (!Number.isFinite(pkrAmount)) return 0;
  return Math.round(pkrAmount * 100);
}

export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isFinite(minorUnits)) return 0;
  return Math.round(minorUnits) / 100;
}

export function formatPkr(minorUnits: number, includeDecimals = false): string {
  const value = fromMinorUnits(minorUnits);
  return `PKR ${value.toLocaleString("en-PK", {
    minimumFractionDigits: includeDecimals ? 2 : 0,
    maximumFractionDigits: includeDecimals ? 2 : 0,
  })}`;
}

export function addMinor(...amountsMinor: number[]): number {
  return amountsMinor.reduce((acc, val) => acc + Math.round(val), 0);
}

export function subtractMinor(aMinor: number, bMinor: number): number {
  return Math.round(aMinor) - Math.round(bMinor);
}

export function multiplyMinorByRate(
  amountMinor: number,
  percentRate: number
): number {
  return Math.round((Math.round(amountMinor) * percentRate) / 100);
}

/**
 * Enforces Double-Entry Accounting Invariant: Sum(Debits) === Sum(Credits) > 0
 */
export function assertBalancedJournal(lines: DoubleEntryInputLine[]): void {
  if (lines.length < 2) {
    throw new Error("A balanced double-entry journal requires at least 2 lines.");
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const line of lines) {
    const debit = Math.round(line.debitMinor);
    const credit = Math.round(line.creditMinor);
    if (debit < 0 || credit < 0) {
      throw new Error("Journal line amounts cannot be negative.");
    }
    if ((debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
      throw new Error(
        "Each journal line must carry either a positive debit OR a positive credit."
      );
    }
    totalDebit += debit;
    totalCredit += credit;
  }

  if (totalDebit !== totalCredit || totalDebit <= 0) {
    throw new Error(
      `Unbalanced Double-Entry Journal rejected: Debits (${totalDebit}) !== Credits (${totalCredit})`
    );
  }
}
