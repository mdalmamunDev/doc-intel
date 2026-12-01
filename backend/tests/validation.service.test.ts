import { EMPTY_EXTRACTION } from "@/schemas/invoice.schema";

jest.mock("@/db/prisma", () => ({
  prisma: {
    extraction: { findFirst: jest.fn().mockResolvedValue(null) },
  },
}));

import { prisma } from "@/db/prisma";
import { validateExtraction, requiresManualReview } from "@/services/validation.service";

describe("validateExtraction", () => {
  it("flags every required field as missing on an empty extraction", async () => {
    const issues = await validateExtraction("doc-1", { ...EMPTY_EXTRACTION });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain("MISSING_FIELD");
    expect(issues.filter((i) => i.code === "MISSING_FIELD")).toHaveLength(4);
    expect(requiresManualReview(issues)).toBe(true);
  });

  it("passes clean, internally consistent data with no issues", async () => {
    const issues = await validateExtraction("doc-2", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-001",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      customerName: "Beta LLC",
      subtotal: 100,
      tax: 10,
      total: 110,
      currency: "USD",
      lineItems: [{ description: "Widget", quantity: 10, unitPrice: 10, lineTotal: 100, confidence: 0.9 }],
      fieldConfidence: { invoiceNumber: 0.95, total: 0.95 },
    });
    expect(issues).toHaveLength(0);
    expect(requiresManualReview(issues)).toBe(false);
  });

  it("flags a subtotal + tax != total mismatch", async () => {
    const issues = await validateExtraction("doc-3", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-002",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      subtotal: 100,
      tax: 10,
      total: 999,
    });
    expect(issues.find((i) => i.code === "TOTAL_MISMATCH")).toBeDefined();
    expect(requiresManualReview(issues)).toBe(true);
  });

  it("flags line items that don't sum to the subtotal", async () => {
    const issues = await validateExtraction("doc-4", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-003",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      subtotal: 100,
      lineItems: [{ description: "Widget", quantity: 1, unitPrice: 50, lineTotal: 50, confidence: 0.8 }],
    });
    expect(issues.find((i) => i.code === "LINE_ITEMS_SUBTOTAL_MISMATCH")).toBeDefined();
  });

  it("flags quantity * unitPrice != lineTotal within a single line item", async () => {
    const issues = await validateExtraction("doc-5", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-004",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      lineItems: [{ description: "Widget", quantity: 3, unitPrice: 10, lineTotal: 999, confidence: 0.8 }],
    });
    expect(issues.find((i) => i.code === "LINE_ITEM_MATH_MISMATCH")).toBeDefined();
  });

  it("flags a negative amount as invalid", async () => {
    const issues = await validateExtraction("doc-6", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-005",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      total: -5,
    });
    expect(issues.find((i) => i.code === "INVALID_NUMBER")).toBeDefined();
  });

  it("flags a duplicate invoice number against another document", async () => {
    (prisma.extraction.findFirst as jest.Mock).mockResolvedValueOnce({ documentId: "doc-other" });
    const issues = await validateExtraction("doc-7", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-006",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      total: 50,
    });
    expect(issues.find((i) => i.code === "DUPLICATE_INVOICE")).toBeDefined();
  });

  it("flags low-confidence fields as warnings needing review", async () => {
    const issues = await validateExtraction("doc-8", {
      ...EMPTY_EXTRACTION,
      invoiceNumber: "INV-007",
      invoiceDate: "2024-01-01",
      supplierName: "Acme Corp",
      total: 50,
      fieldConfidence: { supplierName: 0.2 },
    });
    const warning = issues.find((i) => i.code === "LOW_CONFIDENCE");
    expect(warning?.severity).toBe("WARNING");
  });
});
