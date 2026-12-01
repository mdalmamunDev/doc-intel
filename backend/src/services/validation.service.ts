import { prisma } from "../db/prisma";
import { InvoiceExtraction } from "../schemas/invoice.schema";

export interface ValidationIssueInput {
  severity: "ERROR" | "WARNING";
  code: string;
  field?: string;
  message: string;
}

const REQUIRED_FIELDS: Array<keyof InvoiceExtraction> = ["invoiceNumber", "invoiceDate", "supplierName", "total"];
const AMOUNT_TOLERANCE = 0.01;
const LINE_ITEM_TOLERANCE = 0.02;
const LOW_CONFIDENCE_THRESHOLD = 0.5;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Task 3 — Data Validation. Pure business rules over an already-extracted
 * invoice: missing fields, implausible numbers, internal math consistency
 * (line items -> subtotal -> +tax -> total), and duplicate-invoice
 * detection against everything already in the database. Returns the list of
 * issues; `requiresManualReview` decides whether any ERROR-severity issue
 * means the document should be routed to NEEDS_REVIEW instead of COMPLETED.
 */
export async function validateExtraction(
  documentId: string,
  extraction: InvoiceExtraction,
): Promise<ValidationIssueInput[]> {
  const issues: ValidationIssueInput[] = [];

  for (const field of REQUIRED_FIELDS) {
    if (extraction[field] === null || extraction[field] === undefined) {
      issues.push({
        severity: "ERROR",
        code: "MISSING_FIELD",
        field,
        message: `Required field "${field}" could not be extracted.`,
      });
    }
  }

  for (const field of ["subtotal", "tax", "total"] as const) {
    const value = extraction[field];
    if (value !== null && value !== undefined && (!Number.isFinite(value) || value < 0)) {
      issues.push({
        severity: "ERROR",
        code: "INVALID_NUMBER",
        field,
        message: `"${field}" is not a valid non-negative number (got ${value}).`,
      });
    }
  }

  if (extraction.subtotal != null && extraction.tax != null && extraction.total != null) {
    const expectedTotal = round2(extraction.subtotal + extraction.tax);
    if (Math.abs(expectedTotal - extraction.total) > AMOUNT_TOLERANCE) {
      issues.push({
        severity: "ERROR",
        code: "TOTAL_MISMATCH",
        field: "total",
        message: `subtotal (${extraction.subtotal}) + tax (${extraction.tax}) = ${expectedTotal}, but total is ${extraction.total}.`,
      });
    }
  }

  if (extraction.lineItems.length > 0 && extraction.subtotal != null) {
    const lineItemsWithTotals = extraction.lineItems.filter((li) => li.lineTotal != null);
    if (lineItemsWithTotals.length > 0) {
      const sum = round2(lineItemsWithTotals.reduce((acc, li) => acc + (li.lineTotal ?? 0), 0));
      if (Math.abs(sum - extraction.subtotal) > AMOUNT_TOLERANCE) {
        issues.push({
          severity: "WARNING",
          code: "LINE_ITEMS_SUBTOTAL_MISMATCH",
          field: "subtotal",
          message: `Line items sum to ${sum}, but subtotal is ${extraction.subtotal}.`,
        });
      }
    }
  }

  extraction.lineItems.forEach((item, idx) => {
    if (item.quantity != null && item.unitPrice != null && item.lineTotal != null) {
      const expected = round2(item.quantity * item.unitPrice);
      if (Math.abs(expected - item.lineTotal) > LINE_ITEM_TOLERANCE) {
        issues.push({
          severity: "WARNING",
          code: "LINE_ITEM_MATH_MISMATCH",
          field: `lineItems[${idx}]`,
          message: `quantity (${item.quantity}) x unitPrice (${item.unitPrice}) = ${expected}, but lineTotal is ${item.lineTotal}.`,
        });
      }
    }
  });

  for (const [field, conf] of Object.entries(extraction.fieldConfidence ?? {})) {
    if (conf < LOW_CONFIDENCE_THRESHOLD) {
      issues.push({
        severity: "WARNING",
        code: "LOW_CONFIDENCE",
        field,
        message: `Extracted "${field}" has low confidence (${conf.toFixed(2)}) and should be verified.`,
      });
    }
  }

  if (extraction.invoiceNumber) {
    const duplicate = await prisma.extraction.findFirst({
      where: {
        invoiceNumber: extraction.invoiceNumber,
        documentId: { not: documentId },
        ...(extraction.supplierName ? { supplierName: extraction.supplierName } : {}),
      },
      select: { documentId: true },
    });
    if (duplicate) {
      issues.push({
        severity: "ERROR",
        code: "DUPLICATE_INVOICE",
        field: "invoiceNumber",
        message: `Invoice number "${extraction.invoiceNumber}" already exists on document ${duplicate.documentId}.`,
      });
    }
  }

  return issues;
}

export function requiresManualReview(issues: ValidationIssueInput[]): boolean {
  return issues.some((issue) => issue.severity === "ERROR");
}
