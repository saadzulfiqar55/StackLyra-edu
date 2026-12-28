/**
 * Formats a student's display name from `firstName` and optional `lastName`,
 * ignoring empty strings and legacy `"-"` placeholders so full names never
 * render with trailing spaces or stray dashes.
 */
export function formatStudentName(
  firstName: string | null | undefined,
  lastName?: string | null | undefined,
  fallback = "Student"
): string {
  const first = (firstName ?? "").trim();
  const rawLast = (lastName ?? "").trim();
  const last = rawLast === "-" ? "" : rawLast;
  const combined = [first, last].filter(Boolean).join(" ").trim();
  return combined || fallback;
}

/**
 * Returns 2-letter initials for a student avatar, working cleanly whether the
 * student's full name is stored wholly in `firstName` or split across
 * `firstName` + `lastName`.
 */
export function studentInitials(
  firstName: string | null | undefined,
  lastName?: string | null | undefined
): string {
  const full = formatStudentName(firstName, lastName, "");
  const parts = full.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return "ST";
}
