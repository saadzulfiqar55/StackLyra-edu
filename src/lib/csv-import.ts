/**
 * Shared CSV & Excel/Google-Sheets Tab-Separated Bulk Import Parser (`v0.5.1`)
 */

export interface ParsedTabularData {
  headers: string[];
  normalizedHeaders: string[];
  rows: Array<Record<string, string>>;
}

export function normalizeHeaderName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function splitDelimitedLine(line: string, delimiter: "," | "\t"): string[] {
  if (delimiter === "\t") {
    return line.split("\t").map((cell) => cell.trim());
  }

  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseTabularText(rawText: string): ParsedTabularData {
  const cleaned = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = cleaned
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { headers: [], normalizedHeaders: [], rows: [] };
  }

  const headerLine = lines[0];
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  const delimiter: "," | "\t" = tabCount >= commaCount && tabCount > 0 ? "\t" : ",";

  const headers = splitDelimitedLine(headerLine, delimiter);
  const normalizedHeaders = headers.map(normalizeHeaderName);

  const rows: Array<Record<string, string>> = [];
  for (let r = 1; r < lines.length; r++) {
    const values = splitDelimitedLine(lines[r], delimiter);
    if (values.every((v) => !v)) continue;

    const record: Record<string, string> = {};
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
 * by prefixing cells that begin with =, +, -, @, tab, or carriage return with a single quote.
 */
export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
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
  URL.revokeObjectURL(url);
}
