import { heuristicExtract } from "@/services/llm/heuristicExtractor";

const SAMPLE_INVOICE_TEXT = `
Acme Corporation
123 Business Rd

INVOICE
Invoice Number: INV-2024-001
Invoice Date: 2024-03-15

Bill To: Beta Customer LLC

Widget A   2   10.00   20.00
Widget B   1   30.00   30.00

Subtotal: $50.00
Tax: $5.00
Total: $55.00
`;

describe("heuristicExtract", () => {
  it("extracts invoice number, date, parties, amounts, currency and line items", () => {
    const result = heuristicExtract(SAMPLE_INVOICE_TEXT);
    expect(result.invoiceNumber).toBe("INV-2024-001");
    expect(result.invoiceDate).toBe("2024-03-15");
    expect(result.supplierName).toBe("Acme Corporation");
    expect(result.customerName).toContain("Beta Customer LLC");
    expect(result.subtotal).toBe(50);
    expect(result.tax).toBe(5);
    expect(result.total).toBe(55);
    expect(result.currency).toBe("USD");
    expect(result.lineItems).toHaveLength(2);
    expect(result.lineItems[0]).toMatchObject({ description: "Widget A", quantity: 2, unitPrice: 10, lineTotal: 20 });
  });

  it("never invents values for a document with no invoice-shaped content", () => {
    const result = heuristicExtract("This is just a random memo about the weather.");
    expect(result.invoiceNumber).toBeNull();
    expect(result.total).toBeNull();
    expect(result.lineItems).toHaveLength(0);
  });

  it("returns an all-null result for empty input instead of throwing", () => {
    const result = heuristicExtract("");
    expect(result.invoiceNumber).toBeNull();
    expect(result.lineItems).toEqual([]);
  });

  it("only reports confidence for fields it actually populated", () => {
    const result = heuristicExtract(SAMPLE_INVOICE_TEXT);
    expect(Object.keys(result.fieldConfidence)).toEqual(expect.arrayContaining(["invoiceNumber", "total"]));
    expect(result.fieldConfidence.invoiceNumber).toBeGreaterThan(0);
  });
});
