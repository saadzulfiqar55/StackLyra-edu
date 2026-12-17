/**
 * Shared CSV & Excel/Google-Sheets Tab-Separated Bulk Import Parser (`v0.9.5`)
 * Hardened with size/row/column caps, RFC 4180 multiline quoted cell parsing,
 * null-prototype records, and strict formula-injection neutralization.
 */

export interface ParsedTabularData {
  headers: string[];
  normalizedHeaders: string[];
  rows: Array<Record<string, string>>;
}

const MAX_CSV_CHARS = 5_000_000;
const MAX_CSV_ROWS = 10_000;
const MAX_CSV_COLS = 100;

export function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function parseCsvRows(text: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = "";
  let inQuotes = false;

  const pushCell = () => {
    if (row.length < MAX_CSV_COLS) {
      row.push(current.trim());
    }
    current = "";
  };

  const pushRow = () => {
    pushCell();
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (delimiter === "," && ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      pushCell();
    } else if (ch === "\n" && !inQuotes) {
      pushRow();
      if (rows.length > MAX_CSV_ROWS) break;
    } else {
      current += ch;
    }
  }
  if (current.length > 0 || row.length > 0) {
    pushRow();
  }
  return rows;
}

export function parseTabularText(rawText: string): ParsedTabularData {
  if (rawText.length > MAX_CSV_CHARS) {
    throw new Error("File is too large to parse (maximum 5 MB). Split it into smaller batches.");
  }
  const cleaned = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const firstNewline = cleaned.indexOf("\n");
  const firstLine = (firstNewline >= 0 ? cleaned.slice(0, firstNewline) : cleaned).trim();
  if (!firstLine) {
    return { headers: [], normalizedHeaders: [], rows: [] };
  }

  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const delimiter: "," | "\t" = tabCount >= commaCount && tabCount > 0 ? "\t" : ",";

  const matrix = parseCsvRows(cleaned, delimiter);
  if (matrix.length === 0) {
    return { headers: [], normalizedHeaders: [], rows: [] };
  }

  const headers = matrix[0];
  const normalizedHeaders = headers.map(normalizeHeaderName);

  const rows: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const values = matrix[r];
    if (values.every((v) => !v)) continue;

    const record: Record<string, string> = Object.create(null);
    for (let c = 0; c < normalizedHeaders.length; c++) {
      const key = normalizedHeaders[c];
      if (!key) continue;
      record[key] = (values[c] ?? "").trim();
    }
    rows.push(record);
  }

  return { headers, normalizedHeaders, rows };
}

export function pickField(
  row: Record<string, string>,
  aliases: string[]
): string {
  for (const alias of aliases) {
    const norm = normalizeHeaderName(alias);
    if (row[norm] !== undefined && row[norm] !== "") {
      return row[norm].trim();
    }
  }
  return "";
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (CWE-1236)
 * including leading whitespace/newline variants.
 */
export function escapeCsvCell(value: string): string {
  const safe = /^(?:[\s]*[=+\-@]|[\t\r\n])/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function downloadCsvTemplate(
  filename: string,
  headers: string[],
  sampleRows: string[][]
): void {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...sampleRows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
