import path from "node:path";
import type { FileType } from "@prisma/client";
import { FileTooLargeError, UnsupportedFileTypeError } from "@/utils/errors";
import { config } from "@/config";

/**
 * Security note: we never trust the client-supplied Content-Type or file
 * extension for deciding *what* a file is — only for a first-pass rejection.
 * The authoritative check is the magic-byte signature sniffed from the
 * uploaded bytes themselves, which is what `detectFileType` returns. This
 * stops a renamed `.exe` served with a spoofed `Content-Type: image/png`
 * header from ever reaching the OCR/parsing pipeline.
 */

const MAGIC_CHECKS: Array<{ type: FileType; test: (buf: Buffer) => boolean }> = [
  { type: "PDF", test: (b) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { type: "PNG", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: "JPG", test: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) },
  {
    type: "TIFF",
    test: (b) =>
      b.subarray(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) ||
      b.subarray(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])),
  },
  // XLSX is a zip container (PK\x03\x04); we additionally trust the declared
  // mime type to disambiguate it from a plain zip or docx.
  { type: "XLSX", test: (b) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  // Legacy binary Excel (OLE2 compound file).
  {
    type: "XLS",
    test: (b) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])),
  },
];

function looksLikeText(buf: Buffer): boolean {
  const sample = buf.subarray(0, 4096);
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return false; // NUL byte => binary, never valid CSV
    if (byte < 7 || (byte > 14 && byte < 32)) suspicious++;
  }
  return suspicious / Math.max(sample.length, 1) < 0.02;
}

export function detectFileType(buffer: Buffer, declaredMimeType: string, filename: string): FileType {
  for (const check of MAGIC_CHECKS) {
    if (check.test(buffer)) {
      if (check.type === "XLSX" && !/\.xlsx$/i.test(filename) && declaredMimeType !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
        // Still a zip container but not declared/named as xlsx — reject rather
        // than guess, since it could be a docx/pptx/plain zip in disguise.
        continue;
      }
      return check.type;
    }
  }

  const ext = path.extname(filename).toLowerCase();
  if (ext === ".csv" && looksLikeText(buffer)) return "CSV";
  if (declaredMimeType === "text/csv" && looksLikeText(buffer)) return "CSV";

  throw new UnsupportedFileTypeError(declaredMimeType || ext || "unknown");
}

export function assertWithinSizeLimit(sizeBytes: number): void {
  if (sizeBytes > config.maxUploadSizeBytes) {
    throw new FileTooLargeError(config.MAX_UPLOAD_SIZE_MB);
  }
}

/** Strips directory components and any character that could enable path
 * traversal or be mis-interpreted by the filesystem, keeping only a safe
 * basename. Always combine with storing files under a generated UUID path —
 * this is defense in depth, not the only protection. */
export function sanitizeFilename(filename: string): string {
  const base = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base.length > 0 ? base.slice(-180) : "file";
}
