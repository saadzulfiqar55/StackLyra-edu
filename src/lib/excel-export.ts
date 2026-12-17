"use client";

/**
 * 100% offline native Excel workbook (.xls — SpreadsheetML 2003 XML) exporter.
 * Zero external CDN or third-party dependencies; opens directly in Microsoft Excel,
 * LibreOffice Calc, and Google Sheets.
 *
 * Security:
 * - Strictly escapes all XML control characters.
 * - Neutralizes Excel/CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) on string cells.
 */

export type ExcelCellValue = string | number | null | undefined;

export interface ExcelWorksheet {
  name: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: ExcelCellValue[][];
}

const FORMULA_PREFIX_RE = /^(?:[\s]*[=+\-@]|[\t\r\n])/;

function sanitizeSheetName(raw: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);
  return cleaned || "Sheet";
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function safeSpreadsheetString(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n");
  return FORMULA_PREFIX_RE.test(normalized) ? `'${normalized}` : normalized;
}

function renderCell(val: ExcelCellValue, styleId?: string): string {
  const styleAttr = styleId ? ` ss:StyleID="${styleId}"` : "";
  if (val === null || val === undefined || val === "") {
    return `<Cell${styleAttr}><Data ss:Type="String"></Data></Cell>`;
  }
  if (typeof val === "number" && Number.isFinite(val)) {
    return `<Cell${styleAttr}><Data ss:Type="Number">${val}</Data></Cell>`;
  }
  return `<Cell${styleAttr}><Data ss:Type="String">${escapeXml(
    safeSpreadsheetString(String(val))
  )}</Data></Cell>`;
}

export function buildSpreadsheetXml(sheets: ExcelWorksheet[]): string {
  const usedNames = new Set<string>();
  const sheetXml = sheets
    .map((sheet, idx) => {
      let name = sanitizeSheetName(sheet.name);
      if (usedNames.has(name.toLowerCase())) {
        name = `${name.slice(0, 27)}_${idx + 1}`;
      }
      usedNames.add(name.toLowerCase());

      const colCount = Math.max(sheet.headers.length, 1);
      const rowsXml: string[] = [];

      if (sheet.title) {
        rowsXml.push(
          `<Row ss:Height="24"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Title"><Data ss:Type="String">${escapeXml(
            safeSpreadsheetString(sheet.title)
          )}</Data></Cell></Row>`
        );
      }
      if (sheet.subtitle) {
        rowsXml.push(
          `<Row ss:Height="18"><Cell ss:MergeAcross="${colCount - 1}" ss:StyleID="Subtitle"><Data ss:Type="String">${escapeXml(
            safeSpreadsheetString(sheet.subtitle)
          )}</Data></Cell></Row>`
        );
      }

      rowsXml.push(
        `<Row ss:Height="22">${sheet.headers.map((h) => renderCell(h, "Header")).join("")}</Row>`
      );

      for (const row of sheet.rows) {
        const padded = Array.from({ length: colCount }, (_, c) => row[c] ?? "");
        rowsXml.push(
          `<Row>${padded
            .map((cell) => renderCell(cell, typeof cell === "number" ? "Num" : "Cell"))
            .join("")}</Row>`
        );
      }

      return `<Worksheet ss:Name="${escapeXml(name)}"><Table>${rowsXml.join("")}</Table></Worksheet>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#0E1B3D"/>
  </Style>
  <Style ss:ID="Title">
   <Font ss:FontName="Calibri" ss:Size="13" ss:Bold="1" ss:Color="#0E1B3D"/>
   <Interior ss:Color="#FAF8F3" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="Subtitle">
   <Font ss:FontName="Calibri" ss:Size="9" ss:Italic="1" ss:Color="#5B6479"/>
  </Style>
  <Style ss:ID="Header">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0E1B3D" ss:Pattern="Solid"/>
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/>
   </Borders>
  </Style>
  <Style ss:ID="Cell">
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6E1D4"/>
   </Borders>
  </Style>
  <Style ss:ID="Num">
   <Alignment ss:Horizontal="Right"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E6E1D4"/>
   </Borders>
  </Style>
 </Styles>
 ${sheetXml}
</Workbook>`;
}

export function downloadExcelWorkbook(filename: string, sheets: ExcelWorksheet[]): void {
  const xml = buildSpreadsheetXml(sheets);
  const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".xls") ? filename : `${filename}.xls`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
