import { DocumentStatus, ExtractionMethod } from "@prisma/client";
import { prisma } from "../db/prisma";
import { storage } from "../services/storage.service";
import { extractPdfText } from "../services/pdf.service";
import { ocrImage, ocrPdf } from "../services/ocr.service";
import { parseSpreadsheet, normalizeInvoiceRow } from "../services/sheet.service";
import { extractInvoiceData } from "../services/extraction.service";
import { validateExtraction, requiresManualReview } from "../services/validation.service";
import { runCrossVerification } from "../services/crossVerification.service";
import { upsertDocumentEmbedding } from "../services/embedding.service";
import { invalidateDocumentCaches } from "../services/cache.service";
import { logger } from "../utils/logger";
import { NotFoundError } from "../utils/errors";

async function setStatus(documentId: string, status: DocumentStatus, errorMessage?: string) {
  await prisma.document.update({ where: { id: documentId }, data: { status, errorMessage: errorMessage ?? null } });
  await invalidateDocumentCaches(documentId);
}

interface TextLayerResult {
  pages: Array<{ pageNumber: number; text: string; method: ExtractionMethod; confidence?: number }>;
  pageCount: number;
}

/**
 * Task 1 — Document Processing. Dispatches on file type to the right raw
 * text source: embedded PDF text, OCR (images and scanned/no-text-layer
 * PDFs), or structured spreadsheet parsing. Always returns page-level text
 * so multi-page PDFs and multi-sheet spreadsheets are each captured
 * individually rather than flattened.
 */
async function extractRawContent(documentId: string): Promise<{ pages: TextLayerResult["pages"]; fullText: string }> {
  const document = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
  const buffer = await storage.read(document.storagePath);

  if (document.fileType === "PDF") {
    const pdfResult = await extractPdfText(buffer);
    if (pdfResult.hasTextLayer) {
      return {
        pages: pdfResult.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text, method: "TEXT_LAYER" as const })),
        fullText: pdfResult.pages.map((p) => p.text).join("\n\n"),
      };
    }
    logger.info({ documentId }, "PDF has no usable text layer, falling back to OCR");
    const ocrResult = await ocrPdf(buffer, document.originalFilename, document.checksum);
    return {
      pages: ocrResult.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text, method: "OCR" as const, confidence: p.confidence })),
      fullText: ocrResult.pages.map((p) => p.text).join("\n\n"),
    };
  }

  if (document.fileType === "JPG" || document.fileType === "PNG" || document.fileType === "TIFF") {
    const ocrResult = await ocrImage(buffer, document.originalFilename, document.checksum);
    return {
      pages: ocrResult.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text, method: "OCR" as const, confidence: p.confidence })),
      fullText: ocrResult.pages.map((p) => p.text).join("\n\n"),
    };
  }

  // XLSX / XLS / CSV
  const sheetResult = parseSpreadsheet(buffer, document.originalFilename);
  await prisma.spreadsheetRow.createMany({
    data: sheetResult.rows.map((row) => ({
      documentId,
      sheetName: row.sheetName,
      rowIndex: row.rowIndex,
      data: row.data as never,
      invoiceNumberHint: normalizeInvoiceRow(row.data).invoiceNumber ?? null,
    })),
  });
  return {
    pages: [{ pageNumber: 1, text: sheetResult.searchText, method: "SPREADSHEET" as const }],
    fullText: sheetResult.searchText,
  };
}

/**
 * The full per-document pipeline: Task 1 (extract raw content) -> Task 2 (AI
 * extraction) -> Task 3 (validation) -> cross verification -> search
 * indexing. Invoked by the BullMQ worker for both first-time processing and
 * manual reprocessing (Task 4's failed-job reprocessing), which is why every
 * step is idempotent (re-running overwrites rather than duplicates state).
 */
export async function runDocumentPipeline(documentId: string): Promise<void> {
  const document = await prisma.document.findUnique({ where: { id: documentId } });
  if (!document) throw new NotFoundError("Document", documentId);

  try {
    await setStatus(documentId, "PROCESSING");

    const { pages, fullText } = await extractRawContent(documentId);

    await prisma.page.deleteMany({ where: { documentId } });
    if (document.fileType !== "XLSX" && document.fileType !== "XLS" && document.fileType !== "CSV") {
      await prisma.page.createMany({
        data: pages.map((p) => ({
          documentId,
          pageNumber: p.pageNumber,
          rawText: p.text,
          ocrConfidence: p.confidence ?? null,
          method: p.method,
        })),
      });
    }

    await prisma.document.update({
      where: { id: documentId },
      data: { pageCount: pages.length, searchText: fullText.slice(0, 1_000_000) },
    });

    const isSpreadsheet = document.fileType === "XLSX" || document.fileType === "XLS" || document.fileType === "CSV";
    if (isSpreadsheet) {
      // A spreadsheet's structured data is already captured per-row (Task 1,
      // SpreadsheetRow + invoiceNumberHint above) for cross-verification
      // against PDF invoices — there is no single "the invoice" to run
      // Task 2's invoice-text extractor against (that extractor is built
      // for narrative, labeled text like "Invoice Number: X", not a
      // space-joined dump of a multi-row table), so running it here would
      // just produce confusing, not-meaningfully-wrong garbage. (No call to
      // runCrossVerification here: it keys off this document's own
      // Extraction.invoiceNumber, which spreadsheets don't have — the
      // cross-check that matters, a PDF invoice looking up this
      // spreadsheet's rows by invoiceNumberHint, already works independent
      // of this.)
      //
      // Clean up any Extraction/ValidationIssue a *previous* run may have
      // left (reprocessing must be idempotent — a stale Extraction from an
      // earlier processing attempt should never linger once this run
      // decides a spreadsheet document shouldn't have one).
      await prisma.extraction.deleteMany({ where: { documentId } });
      await prisma.validationIssue.deleteMany({ where: { documentId } });
      await upsertDocumentEmbedding(documentId, fullText || document.originalFilename);
      await setStatus(documentId, "COMPLETED");
      logger.info({ documentId }, "spreadsheet document pipeline completed");
      return;
    }

    await setStatus(documentId, "EXTRACTING");
    const { data, method, rawOutput } = await extractInvoiceData(fullText, document.checksum);

    await prisma.extraction.upsert({
      where: { documentId },
      create: {
        documentId,
        invoiceNumber: data.invoiceNumber,
        invoiceDate: data.invoiceDate,
        supplierName: data.supplierName,
        customerName: data.customerName,
        subtotal: data.subtotal,
        tax: data.tax,
        total: data.total,
        currency: data.currency,
        fieldConfidence: data.fieldConfidence as never,
        extractionMethod: method,
        rawModelOutput: (rawOutput ?? {}) as never,
        lineItems: {
          create: data.lineItems.map((li) => ({
            description: li.description,
            quantity: li.quantity,
            unitPrice: li.unitPrice,
            lineTotal: li.lineTotal,
            confidence: li.confidence,
          })),
        },
      },
      update: {
        invoiceNumber: data.invoiceNumber,
        invoiceDate: data.invoiceDate,
        supplierName: data.supplierName,
        customerName: data.customerName,
        subtotal: data.subtotal,
        tax: data.tax,
        total: data.total,
        currency: data.currency,
        fieldConfidence: data.fieldConfidence as never,
        extractionMethod: method,
        rawModelOutput: (rawOutput ?? {}) as never,
        lineItems: { deleteMany: {}, create: data.lineItems.map((li) => ({
          description: li.description,
          quantity: li.quantity,
          unitPrice: li.unitPrice,
          lineTotal: li.lineTotal,
          confidence: li.confidence,
        })) },
      },
    });

    await setStatus(documentId, "VALIDATING");
    await prisma.validationIssue.deleteMany({ where: { documentId } });
    const issues = await validateExtraction(documentId, data);
    if (issues.length > 0) {
      await prisma.validationIssue.createMany({ data: issues.map((i) => ({ ...i, documentId })) });
    }

    await runCrossVerification(documentId);
    await upsertDocumentEmbedding(documentId, fullText || document.originalFilename);

    const finalStatus: DocumentStatus = requiresManualReview(issues) ? "NEEDS_REVIEW" : "COMPLETED";
    await setStatus(documentId, finalStatus);
    logger.info({ documentId, finalStatus, issueCount: issues.length }, "document pipeline completed");
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error({ err, documentId }, "document pipeline failed");
    await setStatus(documentId, "FAILED", message);
    throw err;
  }
}
