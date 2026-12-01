import { z } from "zod";

/**
 * Canonical shape for Task 2 (AI Information Extraction). Every field is
 * nullable on purpose: the extractor must return `null` for anything it
 * isn't confident about rather than inventing a plausible-looking value —
 * validation.service.ts and the review UI rely on `null` meaning "genuinely
 * unknown", not "zero" or "empty string".
 */
export const lineItemSchema = z.object({
  description: z.string().nullable(),
  quantity: z.number().nullable(),
  unitPrice: z.number().nullable(),
  lineTotal: z.number().nullable(),
  confidence: z.number().min(0).max(1).nullable().default(null),
});

export const invoiceExtractionSchema = z.object({
  invoiceNumber: z.string().nullable(),
  invoiceDate: z.string().nullable(), // kept as the original string; parsing/format checks happen in validation.service
  supplierName: z.string().nullable(),
  customerName: z.string().nullable(),
  subtotal: z.number().nullable(),
  tax: z.number().nullable(),
  total: z.number().nullable(),
  currency: z.string().nullable(),
  lineItems: z.array(lineItemSchema).default([]),
  fieldConfidence: z.record(z.string(), z.number().min(0).max(1)).default({}),
});

export type InvoiceExtraction = z.infer<typeof invoiceExtractionSchema>;
export type LineItemExtraction = z.infer<typeof lineItemSchema>;

export const EMPTY_EXTRACTION: InvoiceExtraction = {
  invoiceNumber: null,
  invoiceDate: null,
  supplierName: null,
  customerName: null,
  subtotal: null,
  tax: null,
  total: null,
  currency: null,
  lineItems: [],
  fieldConfidence: {},
};
