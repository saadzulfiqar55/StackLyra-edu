/**
 * School-timezone date helpers and strict calendar date validators.
 *
 * Default timezone is `Asia/Karachi` (PKT, UTC+5) so schools do not hit
 * a 5-hour UTC date drift between 00:00 and 05:00 local time.
 */

export const DEFAULT_SCHOOL_TIMEZONE = "Asia/Karachi";

/** Returns today's YYYY-MM-DD date in the given IANA timezone (defaults to Asia/Karachi). */
export function schoolTodayIso(timeZone: string = DEFAULT_SCHOOL_TIMEZONE, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Invalid timezone name: fall back to Asia/Karachi
  }
  const shifted = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** Validates that `value` is a real YYYY-MM-DD calendar date (rejects e.g. 2026-02-31). */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/** Validates YYYY-MM where month is 01..12. */
export function isValidBillingMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}
