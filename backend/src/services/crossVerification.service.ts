import { Extraction } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { normalizeInvoiceRow } from "@/services/sheet.service";
import { logger } from "@/utils/logger";

const AMOUNT_TOLERANCE = 0.01;

function compareNumeric(label: string, a: number | null | undefined, b: number | string | null | undefined): string | null {
  if (a == null || b == null || b === "") return null;
  const bNum = typeof b === "string" ? Number.parseFloat(b.replace(/,/g, "")) : b;
  if (!Number.isFinite(bNum)) return null;
  if (Math.abs(a - bNum) > AMOUNT_TOLERANCE) {
    return `${label} differs: ${a} vs ${bNum}`;
  }
  return null;
}

/**
 * Scenario requirement: "pdf - pdf cross verification, pdf - excel cross
 * verification". Once a document's invoice is extracted, this looks for
 * other already-processed documents (PDFs or spreadsheet rows) that claim
 * the same invoice number and compares the financial figures, recording any
 * discrepancy as both a CrossVerification record and a validation issue so
 * it surfaces in the review UI.
 */
export async function runCrossVerification(documentId: string): Promise<void> {
  const extraction = await prisma.extraction.findUnique({ where: { documentId } });
  if (!extraction?.invoiceNumber) return;

  await crossCheckAgainstOtherDocuments(documentId, extraction);
  await crossCheckAgainstSpreadsheetRows(documentId, extraction);
}

async function crossCheckAgainstOtherDocuments(documentId: string, extraction: Extraction): Promise<void> {
  const others = await prisma.extraction.findMany({
    where: { invoiceNumber: extraction.invoiceNumber, documentId: { not: documentId } },
  });

  for (const other of others) {
    const discrepancies = [
      compareNumeric("subtotal", toNum(extraction.subtotal), toNum(other.subtotal)),
      compareNumeric("tax", toNum(extraction.tax), toNum(other.tax)),
      compareNumeric("total", toNum(extraction.total), toNum(other.total)),
    ].filter((d): d is string => d !== null);

    await prisma.crossVerification.upsert({
      where: { sourceDocumentId_targetDocumentId: { sourceDocumentId: documentId, targetDocumentId: other.documentId } },
      update: { isConsistent: discrepancies.length === 0, discrepancies, matchedOn: "invoiceNumber" },
      create: {
        sourceDocumentId: documentId,
        targetDocumentId: other.documentId,
        matchedOn: "invoiceNumber",
        isConsistent: discrepancies.length === 0,
        discrepancies,
      },
    });

    if (discrepancies.length > 0) {
      await prisma.validationIssue.create({
        data: {
          documentId,
          severity: "WARNING",
          code: "CROSS_DOC_MISMATCH",
          field: "total",
          message: `Invoice "${extraction.invoiceNumber}" conflicts with document ${other.documentId}: ${discrepancies.join("; ")}`,
        },
      });
      logger.warn({ documentId, otherDocumentId: other.documentId, discrepancies }, "cross-document mismatch found");
    }
  }
}

async function crossCheckAgainstSpreadsheetRows(documentId: string, extraction: Extraction): Promise<void> {
  const rows = await prisma.spreadsheetRow.findMany({
    where: { invoiceNumberHint: extraction.invoiceNumber, documentId: { not: documentId } },
    take: 50,
  });

  for (const row of rows) {
    const normalized = normalizeInvoiceRow(row.data as Record<string, unknown>);
    const discrepancies = [
      compareNumeric("subtotal", toNum(extraction.subtotal), normalized.subtotal),
      compareNumeric("tax", toNum(extraction.tax), normalized.tax),
      compareNumeric("total", toNum(extraction.total), normalized.total),
    ].filter((d): d is string => d !== null);

    await prisma.crossVerification.upsert({
      where: { sourceDocumentId_targetDocumentId: { sourceDocumentId: documentId, targetDocumentId: row.documentId } },
      update: { isConsistent: discrepancies.length === 0, discrepancies, matchedOn: "invoiceNumber:spreadsheet" },
      create: {
        sourceDocumentId: documentId,
        targetDocumentId: row.documentId,
        matchedOn: "invoiceNumber:spreadsheet",
        isConsistent: discrepancies.length === 0,
        discrepancies,
      },
    });

    if (discrepancies.length > 0) {
      await prisma.validationIssue.create({
        data: {
          documentId,
          severity: "WARNING",
          code: "CROSS_SHEET_MISMATCH",
          field: "total",
          message: `Invoice "${extraction.invoiceNumber}" conflicts with spreadsheet row in document ${row.documentId}: ${discrepancies.join("; ")}`,
        },
      });
    }
  }
}

function toNum(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "object" && v !== null && "toNumber" in (v as object) ? (v as { toNumber(): number }).toNumber() : Number(v);
  return Number.isFinite(n) ? n : null;
}
