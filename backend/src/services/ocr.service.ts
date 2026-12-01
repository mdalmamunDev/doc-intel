import { config } from "@/config";
import { cacheGet, cacheSet, cacheKeys, cacheTtl } from "@/services/cache.service";
import { AppError } from "@/utils/errors";
import { logger } from "@/utils/logger";

export interface OcrPageResult {
  pageNumber: number;
  text: string;
  confidence: number; // 0-100, mean Tesseract word confidence for the page
}

export interface OcrResult {
  pages: OcrPageResult[];
  engine: string;
}

/** Calls the OCR microservice directly, with no caching — exported for
 * scripts/evaluate.ts, which must not depend on Redis being available. */
export async function callOcrService(endpoint: "/ocr/image" | "/ocr/pdf", buffer: Buffer, filename: string): Promise<OcrResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.OCR_TIMEOUT_MS);

  try {
    const form = new FormData();
    form.append("file", new Blob([buffer]), filename);

    const res = await fetch(`${config.OCR_SERVICE_URL}${endpoint}`, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new AppError(`OCR service responded ${res.status}: ${body}`, 502, "OCR_SERVICE_ERROR");
    }

    return (await res.json()) as OcrResult;
  } catch (err) {
    if ((err as Error).name === "AbortError") {
      throw new AppError("OCR service timed out", 504, "OCR_TIMEOUT");
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/** OCR is deterministic per input file, so results are memoized by file
 * checksum — re-processing the same document (or retrying a failed job)
 * never re-pays the OCR cost. */
async function cachedOcr(
  endpoint: "/ocr/image" | "/ocr/pdf",
  buffer: Buffer,
  filename: string,
  checksum: string,
): Promise<OcrResult> {
  const key = cacheKeys.ocrResult(checksum);
  const cached = await cacheGet<OcrResult>(key);
  if (cached) {
    logger.debug({ checksum }, "ocr cache hit");
    return cached;
  }
  const result = await callOcrService(endpoint, buffer, filename);
  await cacheSet(key, result, cacheTtl.ocrResult);
  return result;
}

export function ocrImage(buffer: Buffer, filename: string, checksum: string): Promise<OcrResult> {
  return cachedOcr("/ocr/image", buffer, filename, checksum);
}

/** Rasterizes every page of the PDF server-side (python-ocr, via PyMuPDF)
 * and runs Tesseract over each page image — used when `pdf.service` detects
 * no usable embedded text layer (scanned invoices saved as PDF). */
export function ocrPdf(buffer: Buffer, filename: string, checksum: string): Promise<OcrResult> {
  return cachedOcr("/ocr/pdf", buffer, filename, checksum);
}
