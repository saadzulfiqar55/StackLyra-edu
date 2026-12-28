/**
 * Strict validation & client-side preparation for Fee Payment Bank Receipt attachments
 * (bank deposit slips, IBFT / online transfer screenshots, mobile wallet receipts, PDF slips)
 * plus shared magic-byte & strict base64 data-URL validation for student photos & brand logos.
 *
 * Security:
 * - Enforces strict base64 structure (multiple of 4, canonical `=` / `==` padding only at end).
 * - Verifies actual decoded file magic bytes against declared MIME type (blocks disguised HTML/JS/SVG).
 * - Enforces canonical download filename extension derived from the verified MIME type.
 */

export const MAX_BANK_RECEIPT_BYTES = 2 * 1024 * 1024; // 2 MB decoded
export const MAX_BANK_RECEIPT_DATA_URL_LEN = 2_850_000; // ~2 MB base64 + header

export type SafeDataUrlMime =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf";

const STRICT_BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const MIME_TO_EXT: Record<SafeDataUrlMime, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

function decodePrefixBytes(b64: string, maxChars = 24): Uint8Array | null {
  try {
    const sliceLen = Math.min(b64.length, Math.floor(maxChars / 4) * 4);
    if (sliceLen < 4) return null;
    const sample = b64.slice(0, sliceLen);
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(sample, "base64"));
    }
    if (typeof atob === "function") {
      const bin = atob(sample);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return null;
  } catch {
    return null;
  }
}

function matchesMagicBytes(mime: SafeDataUrlMime, bytes: Uint8Array): boolean {
  switch (mime) {
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 && // R
        bytes[1] === 0x49 && // I
        bytes[2] === 0x46 && // F
        bytes[3] === 0x46 && // F
        bytes[8] === 0x57 && // W
        bytes[9] === 0x45 && // E
        bytes[10] === 0x42 && // B
        bytes[11] === 0x50 // P
      );
    case "application/pdf":
      return (
        bytes.length >= 5 &&
        bytes[0] === 0x25 && // %
        bytes[1] === 0x50 && // P
        bytes[2] === 0x44 && // D
        bytes[3] === 0x46 && // F
        bytes[4] === 0x2d // -
      );
    default:
      return false;
  }
}

/**
 * Validates a `data:<mime>;base64,<payload>` string against an allowlist of MIME types,
 * strict base64 encoding, decoded byte size cap, and leading magic bytes.
 */
export function isValidTypedDataUrl(
  raw: string,
  allowedMimes: readonly SafeDataUrlMime[],
  maxBytes: number,
  maxSerializedLen?: number
): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (maxSerializedLen !== undefined && trimmed.length > maxSerializedLen) {
    return false;
  }
  const match = trimmed.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return false;
  const mime = match[1] as SafeDataUrlMime;
  const b64 = match[2];
  if (!allowedMimes.includes(mime)) return false;
  if (b64.length === 0 || b64.length % 4 !== 0 || !STRICT_BASE64_RE.test(b64)) {
    return false;
  }
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const decodedBytes = (b64.length / 4) * 3 - padding;
  if (decodedBytes <= 0 || decodedBytes > maxBytes) return false;
  const prefix = decodePrefixBytes(b64, 24);
  if (!prefix || !matchesMagicBytes(mime, prefix)) return false;
  return true;
}

export function extractDataUrlMime(raw: string | null | undefined): SafeDataUrlMime | null {
  const m = (raw ?? "").trim().match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,/);
  return (m?.[1] as SafeDataUrlMime) ?? null;
}

export function sanitizeReceiptFilename(
  name: string | null | undefined,
  dataUrlOrMime?: string | null
): string {
  const cleaned = (name ?? "")
    .replace(/[\r\n\t]/g, " ")
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
    .trim();
  const mime =
    dataUrlOrMime && dataUrlOrMime.startsWith("data:")
      ? extractDataUrlMime(dataUrlOrMime)
      : ((dataUrlOrMime as SafeDataUrlMime | undefined) ?? null);
  const canonicalExt = mime ? MIME_TO_EXT[mime] : null;
  if (canonicalExt) {
    const base = (cleaned.replace(/\.[^.\s]{1,12}$/, "").trim() || "bank-receipt").slice(
      0,
      120 - canonicalExt.length
    );
    return `${base}${canonicalExt}`;
  }
  return cleaned.slice(0, 120);
}

const BANK_RECEIPT_MIMES: readonly SafeDataUrlMime[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
];

export function isValidBankReceiptDataUrl(raw: string): boolean {
  return isValidTypedDataUrl(
    raw,
    BANK_RECEIPT_MIMES,
    MAX_BANK_RECEIPT_BYTES,
    MAX_BANK_RECEIPT_DATA_URL_LEN
  );
}

export function isPdfReceiptDataUrl(url: string): boolean {
  return url.startsWith("data:application/pdf;base64,");
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode the selected image."));
    img.src = src;
  });
}

/**
 * Converts a validated `data:application/pdf;base64,...` URI into an isolated Blob
 * so it can be previewed in an iframe under `frame-src 'self' blob:` without enabling `data:` frames.
 */
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const mime = extractDataUrlMime(dataUrl);
  const comma = dataUrl.indexOf(",");
  if (!mime || comma < 0) return null;
  try {
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Client-side helper: accepts a JPEG/PNG/WebP image or PDF receipt file.
 * Large camera photos are automatically scaled (max 1400px) & compressed to JPEG
 * so phone photos attach reliably without hitting payload limits.
 */
export async function prepareBankReceiptFile(file: File): Promise<{
  dataUrl: string;
  fileName: string;
  sizeBytes: number;
  isPdf: boolean;
}> {
  const mime = (file.type || "").toLowerCase();
  const rawName = file.name || "bank-receipt";
  const looksLikePdf = mime === "application/pdf" || (!mime && /\.pdf$/i.test(rawName));

  if (looksLikePdf) {
    if (file.size > MAX_BANK_RECEIPT_BYTES) {
      throw new Error("PDF receipt must be 2 MB or smaller.");
    }
    const dataUrl = await readBlobAsDataUrl(file);
    if (!isValidBankReceiptDataUrl(dataUrl)) {
      throw new Error("Invalid PDF file. Please choose a standard PDF receipt.");
    }
    return {
      dataUrl,
      fileName: sanitizeReceiptFilename(rawName, "application/pdf"),
      sizeBytes: file.size,
      isPdf: true,
    };
  }

  if (
    mime === "image/jpeg" ||
    mime === "image/png" ||
    mime === "image/webp" ||
    mime.startsWith("image/")
  ) {
    const rawDataUrl = await readBlobAsDataUrl(file);
    if (
      (mime === "image/jpeg" || mime === "image/png" || mime === "image/webp") &&
      file.size <= 450 * 1024 &&
      isValidBankReceiptDataUrl(rawDataUrl)
    ) {
      return {
        dataUrl: rawDataUrl,
        fileName: sanitizeReceiptFilename(rawName, rawDataUrl),
        sizeBytes: file.size,
        isPdf: false,
      };
    }

    const img = await loadImage(rawDataUrl);
    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image compression is unavailable in this browser.");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    let dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    if (!isValidBankReceiptDataUrl(dataUrl)) {
      dataUrl = canvas.toDataURL("image/jpeg", 0.65);
    }
    if (!isValidBankReceiptDataUrl(dataUrl)) {
      throw new Error(
        "Receipt image is too large even after compression. Use a smaller image (<= 2 MB)."
      );
    }

    const b64Len = dataUrl.slice(dataUrl.indexOf(",") + 1).length;
    const approxBytes = Math.floor((b64Len * 3) / 4);
    return {
      dataUrl,
      fileName: sanitizeReceiptFilename(rawName, "image/jpeg"),
      sizeBytes: approxBytes,
      isPdf: false,
    };
  }

  throw new Error(
    "Only JPG, PNG, WebP images or PDF files are supported for bank receipts."
  );
}
